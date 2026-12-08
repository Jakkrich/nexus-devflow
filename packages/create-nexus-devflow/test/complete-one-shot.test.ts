import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { promisify } from "node:util";
import {
  executeCompletionArchive,
  prepareCompletionArchive
} from "../lib/completion-archive.js";

const exec = promisify(execFile);

async function git(dir: string, args: string[]): Promise<string> {
  const { stdout } = await exec("git", ["-C", dir, ...args], { encoding: "utf8" });
  return stdout;
}

const SPEC = [
  "# Spec",
  "",
  "**Status:** verified",
  "",
  "## Implementation Checklist",
  "- [x] Task 1",
  ""
].join("\n");

async function seedRun(dir: string, runId: string): Promise<void> {
  const runDir = path.join(dir, "devflow", "context", runId);
  await fs.mkdir(runDir, { recursive: true });
  await fs.writeFile(path.join(runDir, "spec.md"), SPEC, "utf8");
}

/**
 * A repository whose first branch is `feature/x`: the initial commit lives on
 * the feature branch, so there is no `main` and no `master` to use as the base.
 */
async function makeFeatureOnlyRepo(runId: string): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "devflow-fix-a-feature-only-"));
  await git(dir, ["init", "-q"]);
  await git(dir, ["config", "user.email", "fixa@example.com"]);
  await git(dir, ["config", "user.name", "FixA"]);
  await git(dir, ["checkout", "-q", "-b", `feature/${runId}`]);
  await fs.mkdir(path.join(dir, "devflow"), { recursive: true });
  await fs.writeFile(path.join(dir, "AGENTS.md"), "# Agents\n", "utf8");
  await fs.writeFile(path.join(dir, "devflow", "build-plan.md"), "- [ ] 1. Greet function\n", "utf8");
  await fs.mkdir(path.join(dir, "devflow", "history"), { recursive: true });
  await fs.writeFile(
    path.join(dir, "devflow", "history", "HISTORY.md"),
    "| Date | ID | Title |\n|---|---|---|\n",
    "utf8"
  );
  await seedRun(dir, runId);
  await git(dir, ["add", "-A"]);
  await git(dir, ["commit", "-q", "-m", "feat: initial work"]);
  return dir;
}

async function makeMainRepo(runId: string): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "devflow-fix-a-main-"));
  await git(dir, ["init", "-q"]);
  await git(dir, ["config", "user.email", "fixa@example.com"]);
  await git(dir, ["config", "user.name", "FixA"]);
  await fs.writeFile(path.join(dir, "AGENTS.md"), "# Agents\n", "utf8");
  await fs.mkdir(path.join(dir, "devflow"), { recursive: true });
  await fs.writeFile(path.join(dir, "devflow", "build-plan.md"), "- [ ] 1. Greet function\n", "utf8");
  await fs.mkdir(path.join(dir, "devflow", "history"), { recursive: true });
  await fs.writeFile(
    path.join(dir, "devflow", "history", "HISTORY.md"),
    "| Date | ID | Title |\n|---|---|---|\n",
    "utf8"
  );
  await git(dir, ["add", "-A"]);
  await git(dir, ["commit", "-q", "-m", "chore: baseline"]);
  await git(dir, ["branch", "-M", "main"]);
  await git(dir, ["checkout", "-q", "-b", `feature/${runId}`]);
  await seedRun(dir, runId);
  await git(dir, ["add", "-A"]);
  await git(dir, ["commit", "-q", "-m", "feat: work"]);
  return dir;
}

test("prepare falls back to the root commit when the repo has no main/master", async () => {
  const runId = "001-greet";
  const dir = await makeFeatureOnlyRepo(runId);
  try {
    // Precondition: there really is no main or master to use as a base.
    const branches = await git(dir, ["for-each-ref", "refs/heads/", "--format=%(refname:short)"]);
    assert.doesNotMatch(branches, /\bmain\b|\bmaster\b/);

    const result = await prepareCompletionArchive(dir, { runId, allowDefaultBranch: true });
    assert.equal(result.ok, true, `prepare should not fail without main: ${result.message}`);

    const rootCommit = (await git(dir, ["rev-list", "--max-parents=0", "HEAD"])).trim().split(/\r?\n/)[0];
    assert.equal(result.annotation?.baseRef, rootCommit, "the root commit becomes the base");
    assert.ok(
      result.warnings.some((warning) => /root commit/i.test(warning)),
      `expected a root-commit warning, got ${JSON.stringify(result.warnings)}`
    );
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test("prepare on a repo with main keeps its behaviour and adds no fallback warning", async () => {
  const runId = "002-greet";
  const dir = await makeMainRepo(runId);
  try {
    const result = await prepareCompletionArchive(dir, { runId });
    assert.equal(result.ok, true, `prepare should pass normally: ${result.message}`);
    assert.equal(result.annotation?.baseRef, "refs/heads/main", "main stays the base");
    assert.deepEqual(result.warnings, [], "no fallback warning when main exists");
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test("archive reports the remaining ledger steps and keeps the source context", async () => {
  const runId = "001-greet";
  const dir = await makeFeatureOnlyRepo(runId);
  try {
    const result = await executeCompletionArchive(dir, { runId, allowDefaultBranch: true });
    assert.equal(result.ok, true, `archive should succeed: ${result.message}`);
    assert.equal(result.written, true);

    const steps = result.remainingSteps;
    assert.ok(
      steps.some((step) => /build-plan item 1/.test(step)),
      `expected a build-plan step, got ${JSON.stringify(steps)}`
    );
    assert.ok(
      steps.some((step) => /HISTORY\.md/.test(step)),
      `expected a HISTORY step, got ${JSON.stringify(steps)}`
    );
    assert.ok(
      steps.some((step) => /devflow\/context\/001-greet\//.test(step)),
      `expected a context cleanup step, got ${JSON.stringify(steps)}`
    );

    // Deleting the context is offered last so following the list cannot destroy
    // the source spec before the archive commit exists.
    assert.match(steps[steps.length - 1], /Delete devflow\/context\//);

    // And the CLI must not have deleted it for us.
    const contextExists = await fs
      .stat(path.join(dir, "devflow", "context", runId))
      .then(() => true)
      .catch(() => false);
    assert.equal(contextExists, true, "the source context must survive the archive");

    const archiveExists = await fs
      .stat(path.join(dir, "devflow", "history", "features", `${runId}.md`))
      .then(() => true)
      .catch(() => false);
    assert.equal(archiveExists, true, "the archive file itself is written");
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});
