import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { promisify } from "node:util";
import { GatekeeperEngine } from "../lib/gatekeeper-engine.js";
import { prepareCompletionArchive } from "../lib/completion-archive.js";
import { parseChecklistSteps } from "../lib/branch-context.js";
import { clearGitStatusCache } from "../lib/git-status.js";

const exec = promisify(execFile);

async function git(dir: string, args: string[]): Promise<void> {
  await exec("git", ["-C", dir, ...args], { encoding: "utf8" });
}

async function makeRepo(prefix: string): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), prefix));
  await git(dir, ["init", "-q"]);
  await git(dir, ["config", "user.email", "gate@example.com"]);
  await git(dir, ["config", "user.name", "Gate"]);
  await fs.mkdir(path.join(dir, "devflow", "context"), { recursive: true });
  await fs.mkdir(path.join(dir, ".agents", "skills"), { recursive: true });
  await fs.writeFile(path.join(dir, "AGENTS.md"), "# DevFlow Instructions\n", "utf8");
  await git(dir, ["add", "-A"]);
  await git(dir, ["commit", "-q", "-m", "chore: baseline"]);
  return dir;
}

test("the gate stops calling an uncommitted workspace clean", async () => {
  // Two separate repositories: git status is cached per path for 2s, so reusing
  // one directory would read a stale "clean" answer instead of testing the gate.
  const cleanDir = await makeRepo("gate-honesty-clean-");
  const dirtyDir = await makeRepo("gate-honesty-dirty-");
  try {
    const cleanReport = await new GatekeeperEngine(cleanDir).evaluate();
    assert.equal(cleanReport.workingTree.available, true);
    assert.equal(cleanReport.workingTree.clean, true);
    assert.match(cleanReport.summary, /clean with 0 blockers/);
    assert.ok(
      !cleanReport.warnings.some((warning) => warning.includes("uncommitted_changes")),
      "a clean tree must not warn about uncommitted work"
    );

    // A second repo, one uncommitted file, never read by the gate before.
    await fs.writeFile(path.join(dirtyDir, "index.js"), "console.log(1);\n", "utf8");
    const dirtyReport = await new GatekeeperEngine(dirtyDir).evaluate();

    assert.equal(dirtyReport.workingTree.available, true);
    assert.equal(dirtyReport.workingTree.clean, false);
    assert.ok(dirtyReport.workingTree.changedFiles >= 1);
    assert.doesNotMatch(
      dirtyReport.summary,
      /Workspace is clean with 0 blockers/,
      "the summary must not claim a dirty workspace is clean"
    );
    assert.match(dirtyReport.summary, /uncommitted/);
    assert.ok(
      dirtyReport.warnings.some((warning) => warning.includes("uncommitted_changes")),
      "an uncommitted file must surface as a warning"
    );
  } finally {
    await fs.rm(cleanDir, { recursive: true, force: true });
    await fs.rm(dirtyDir, { recursive: true, force: true });
  }
});

test("a parent checklist item with every child ticked counts as done", () => {
  const nested = [
    "## Implementation Checklist",
    "- [ ] 4. Authentication",
    "  - [x] 4a. Registration",
    "  - [x] 4b. Login",
    "- [ ] 5. Notifications",
    "  - [x] 5a. Email",
    "  - [ ] 5b. Push",
    ""
  ].join("\n");

  const steps = parseChecklistSteps(nested);
  const auth = steps.find((step) => step.title.includes("Authentication"));
  const notifications = steps.find((step) => step.title.includes("Notifications"));

  assert.equal(auth?.checked, true, "all children ticked means the parent is done");
  assert.equal(notifications?.checked, false, "one unticked child keeps the parent open");

  // A parent with no children keeps its own state.
  const leafOnly = parseChecklistSteps("## Checklist\n- [ ] 1. Standalone\n");
  assert.equal(leafOnly[0]?.checked, false);

  // Grandchildren resolve first, so a deep finish propagates upward.
  const deep = [
    "## Checklist",
    "- [ ] 4. Auth",
    "  - [ ] 4a. Registration",
    "    - [x] 4a-i. Form",
    "    - [x] 4a-ii. Validation",
    ""
  ].join("\n");
  const deepSteps = parseChecklistSteps(deep);
  assert.equal(deepSteps.find((step) => step.title.includes("4a. Registration"))?.checked, true);
  assert.equal(deepSteps.find((step) => step.title.includes("4. Auth"))?.checked, true);
});

test("archiving refuses a spec whose checklist still has open steps", async () => {
  const dir = await makeRepo("gate-honesty-archive-");
  try {
    const runId = "001-demo";
    const runDir = path.join(dir, "devflow", "context", runId);
    await fs.mkdir(runDir, { recursive: true });

    // Open step: the archive must refuse.
    await fs.writeFile(
      path.join(runDir, "spec.md"),
      "# Spec\n\n**Status:** verified\n\n## Implementation Checklist\n- [x] Task 1\n- [ ] Task 2\n",
      "utf8"
    );
    await git(dir, ["add", "-A"]);
    await git(dir, ["commit", "-q", "-m", "feat: spec with an open step"]);

    const blocked = await prepareCompletionArchive(dir, { runId, allowDefaultBranch: true });
    assert.equal(blocked.ok, false);
    if (blocked.ok === false) {
      assert.equal(blocked.code, "incomplete_checklist");
      assert.match(blocked.message, /unchecked step/);
    }

    // All steps ticked (nested parent + children): the archive proceeds past the
    // checklist gate, so the failure is no longer `incomplete_checklist`.
    await fs.writeFile(
      path.join(runDir, "spec.md"),
      [
        "# Spec",
        "",
        "**Status:** verified",
        "",
        "## Implementation Checklist",
        "- [x] Task 1",
        "- [ ] 4. Authentication",
        "  - [x] 4a. Registration",
        "  - [x] 4b. Login",
        ""
      ].join("\n"),
      "utf8"
    );
    await git(dir, ["add", "-A"]);
    await git(dir, ["commit", "-q", "-m", "feat: spec fully done"]);

    const after = await prepareCompletionArchive(dir, { runId, allowDefaultBranch: true });
    if (after.ok === false) {
      assert.notEqual(
        after.code,
        "incomplete_checklist",
        `nested checklist should pass, got ${after.code}: ${after.message}`
      );
    }
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});
