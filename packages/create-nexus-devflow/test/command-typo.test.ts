import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { promisify } from "node:util";

const exec = promisify(execFile);
const repoRoot = path.resolve(import.meta.dirname, "../../..");
const cliPath = path.join(repoRoot, "packages", "create-nexus-devflow", "dist", "bin", "create-nexus-devflow.js");

interface RunResult {
  readonly code: number;
  readonly stderr: string;
  readonly stdout: string;
}

/** Runs the CLI and captures the exit code instead of throwing on a non-zero one. */
async function runCli(cwd: string, args: readonly string[]): Promise<RunResult> {
  try {
    const { stdout, stderr } = await exec(process.execPath, [cliPath, ...args], {
      cwd,
      encoding: "utf8"
    });
    return { code: 0, stdout, stderr };
  } catch (error) {
    const failure = error as { code?: number; stdout?: string; stderr?: string };
    return {
      code: typeof failure.code === "number" ? failure.code : 1,
      stdout: failure.stdout ?? "",
      stderr: failure.stderr ?? ""
    };
  }
}

async function makeScratch(): Promise<string> {
  return fs.mkdtemp(path.join(os.tmpdir(), "devflow-typo-"));
}

test("a misspelled command is refused with the nearest real command and creates no directory", async () => {
  const dir = await makeScratch();
  try {
    // The fieldtest case: `featre` used to install 122 files into ./featre and exit 0.
    for (const [typo, expected] of [
      ["featre", "feature"],
      ["statu", "status"],
      ["eviden", "evidence"],
      ["check-gat", "check-gate"]
    ] as const) {
      const result = await runCli(dir, [typo, "-y"]);
      assert.notEqual(result.code, 0, `"${typo}" must not exit 0`);
      assert.match(
        `${result.stderr}${result.stdout}`,
        new RegExp(`Did you mean "${expected}"`),
        `"${typo}" should suggest "${expected}", got: ${result.stderr}${result.stdout}`
      );
      await assert.rejects(
        () => fs.stat(path.join(dir, typo)),
        `"${typo}" must not create a directory`
      );
    }
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test("an intentional target directory is not mistaken for a misspelling", async () => {
  const dir = await makeScratch();
  try {
    // A project named `my-app` is far from every command name, so the typo guard
    // must let it through to the installer rather than refuse it.
    const result = await runCli(dir, ["my-app", "-y"]);
    assert.doesNotMatch(
      `${result.stderr}${result.stdout}`,
      /Did you mean/,
      "an intentional directory name must not trigger the near-miss guard"
    );
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test("--target installs into the named directory, which is not treated as a command", async () => {
  const dir = await makeScratch();
  try {
    const result = await runCli(dir, ["--target", "mydir", "-y"]);
    assert.doesNotMatch(
      `${result.stderr}${result.stdout}`,
      /Did you mean/,
      "--target is an explicit option and must never go through the typo guard"
    );
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});
