import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { promisify } from "node:util";
import { allocateRunningId } from "../lib/branch-context.js";

const exec = promisify(execFile);
const repoRoot = path.resolve(import.meta.dirname, "../../..");
const cliPath = path.join(repoRoot, "packages", "create-nexus-devflow", "dist", "bin", "create-nexus-devflow.js");

async function git(dir: string, args: string[]): Promise<string> {
  const { stdout } = await exec("git", ["-C", dir, ...args], { encoding: "utf8" });
  return stdout;
}

async function makeRepo(prefix: string): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), prefix));
  await git(dir, ["init", "-q"]);
  await git(dir, ["config", "user.email", "id@example.com"]);
  await git(dir, ["config", "user.name", "Id"]);
  await fs.mkdir(path.join(dir, "devflow", "context"), { recursive: true });
  await fs.writeFile(path.join(dir, "AGENTS.md"), "# Agents\n", "utf8");
  await git(dir, ["add", "-A"]);
  await git(dir, ["commit", "-q", "-m", "chore: baseline"]);
  await git(dir, ["branch", "-M", "main"]);
  return dir;
}

test("allocateRunningId reserves an ID, writes the workspace, and releases the lock", async () => {
  const dir = await makeRepo("devflow-id-allocate-");
  try {
    const first = await allocateRunningId(dir, { slug: "greet-function" });
    assert.equal(first.id, "001");
    assert.equal(first.runId, "001-greet-function");
    await assert.doesNotReject(fs.stat(path.join(first.contextPath, "stage.md")));

    // The lock must be gone once the call returns, or the next run would collide.
    const reservations = path.join(dir, ".git", "devflow-id-reservations");
    const locks = await fs.readdir(reservations).catch(() => [] as string[]);
    assert.deepEqual(locks.filter((name) => name.endsWith(".lock")), [], "no lock may leak");

    const second = await allocateRunningId(dir, { slug: "second-thing" });
    assert.equal(second.id, "002", "an allocated workspace counts as taken");
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test("a build attempt greater than one gets the --build-N suffix", async () => {
  const dir = await makeRepo("devflow-id-build-");
  try {
    const allocated = await allocateRunningId(dir, { slug: "retry-me", buildAttempt: 2 });
    assert.match(allocated.runId, /--build-2$/, `got ${allocated.runId}`);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test("two concurrent processes reserve different running IDs", async () => {
  const dir = await makeRepo("devflow-id-concurrent-");
  try {
    // The package's own `pretest` builds dist before this suite runs, so the CLI
    // must already be there. Assert it rather than shelling out to npm, which is
    // not spawnable without a shell on Windows.
    await fs.stat(cliPath);

    const racers = ["alpha", "beta"].map((slug) =>
      exec(
        process.execPath,
        [cliPath, "id", "allocate", "--slug", slug, "--target", dir, "--json"],
        { encoding: "utf8" }
      )
        .then((result) => JSON.parse(result.stdout) as { ok: boolean; id: string; runId: string })
        .catch((error: { stdout?: string }) => JSON.parse(error.stdout ?? "{}"))
    );

    const results = await Promise.all(racers);
    const ids = results.map((entry) => entry.id);

    assert.equal(results.filter((entry) => entry.ok).length, 2, `both should succeed: ${JSON.stringify(results)}`);
    assert.notEqual(ids[0], ids[1], `concurrent allocations must differ, got ${JSON.stringify(ids)}`);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});
