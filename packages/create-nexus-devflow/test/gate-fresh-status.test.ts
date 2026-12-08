import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { promisify } from "node:util";
import { GatekeeperEngine } from "../lib/gatekeeper-engine.js";

const exec = promisify(execFile);

async function git(dir: string, args: string[]): Promise<void> {
  await exec("git", ["-C", dir, ...args], { encoding: "utf8" });
}

async function makeRepo(): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "devflow-fresh-gate-"));
  await git(dir, ["init", "-q"]);
  await git(dir, ["config", "user.email", "fresh@example.com"]);
  await git(dir, ["config", "user.name", "Fresh"]);
  await fs.mkdir(path.join(dir, "devflow", "context"), { recursive: true });
  await fs.mkdir(path.join(dir, ".agents", "skills"), { recursive: true });
  await fs.writeFile(path.join(dir, "AGENTS.md"), "# DevFlow Instructions\n", "utf8");
  await git(dir, ["add", "-A"]);
  await git(dir, ["commit", "-q", "-m", "chore: baseline"]);
  return dir;
}

/**
 * The gate must read the tree as it is when it runs, not as it was when an
 * earlier command looked. `git-status.ts` caches per path for 2 seconds, so this
 * test deliberately reuses ONE repository and evaluates twice back to back —
 * removing `{ freshGitStatus: true }` from the gate makes it fail.
 */
test("the gate sees uncommitted work written moments after a previous evaluation", async () => {
  const dir = await makeRepo();
  try {
    const first = await new GatekeeperEngine(dir).evaluate();
    assert.equal(first.workingTree.clean, true, "the baseline commit must read as clean");

    // Written immediately, well inside the 2s git-status cache window.
    await fs.writeFile(path.join(dir, "index.js"), "console.log(1);\n", "utf8");

    const second = await new GatekeeperEngine(dir).evaluate();
    assert.equal(
      second.workingTree.clean,
      false,
      "a file written after the first evaluation must be visible to the second one (cache bypass)"
    );
    assert.ok(second.workingTree.changedFiles >= 1);
    assert.match(second.summary, /uncommitted/);
    assert.ok(
      second.warnings.some((warning) => warning.includes("uncommitted_changes")),
      "the warning must fire on the fresh read too"
    );
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test("an injected status still wins over the fresh read", async () => {
  const dir = await makeRepo();
  try {
    // Callers that already computed a status must keep their say; the gate must
    // not silently re-read the tree and contradict them.
    const { readProjectStatus } = await import("../lib/status.js");
    const base = await readProjectStatus(dir);

    const injectedReport = await new GatekeeperEngine(dir).evaluate({
      status: {
        ...base,
        git: {
          available: true,
          branch: "main",
          clean: false,
          changedFiles: 7,
          lastCommit: "injected",
          upstream: null,
          ahead: null,
          behind: null,
          isWorktree: false,
          mainWorktreeRoot: null
        }
      }
    });

    assert.equal(
      injectedReport.workingTree.changedFiles,
      7,
      "options.status must still be honoured over a fresh read"
    );
    assert.equal(injectedReport.workingTree.clean, false);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});
