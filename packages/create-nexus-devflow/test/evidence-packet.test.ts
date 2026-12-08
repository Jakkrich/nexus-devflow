import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { inspectRunEvidence, inspectVerifyDriverSkill } from "../lib/evidence-packet.js";
import {
  COMMIT_EVIDENCE_FILENAME,
  evaluateReuseForCommand,
  formatCommitEvidenceHuman,
  readCommitEvidence,
  readCommitSnapshot,
  recordCommitCheck
} from "../lib/commit-evidence.js";

async function makeGitProject(): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "devflow-commit-evidence-"));
  await fs.mkdir(path.join(dir, "devflow", "reports", "001-demo"), { recursive: true });
  await fs.writeFile(path.join(dir, "devflow", "reports", "001-demo", "verify.log"), "PASS\n", "utf8");
  await fs.writeFile(path.join(dir, "README.md"), "# demo\n", "utf8");

  const run = async (args: string[]): Promise<void> => {
    const { execFile } = await import("node:child_process");
    const { promisify } = await import("node:util");
    const exec = promisify(execFile);
    await exec("git", ["-C", dir, ...args], { encoding: "utf8" });
  };

  await run(["init", "-q"]);
  await run(["config", "user.email", "demo@example.com"]);
  await run(["config", "user.name", "Demo"]);
  await run(["checkout", "-q", "-b", "feature/001-demo"]);
  await run(["add", "-A"]);
  await run(["commit", "-q", "-m", "feat: demo"]);
  return dir;
}

async function commitAll(dir: string, message: string): Promise<void> {
  const { execFile } = await import("node:child_process");
  const { promisify } = await import("node:util");
  const exec = promisify(execFile);
  await exec("git", ["-C", dir, "add", "-A"], { encoding: "utf8" });
  await exec("git", ["-C", dir, "commit", "-q", "-m", message], { encoding: "utf8" });
}

test("inspectRunEvidence returns absent for null, unsafe traversal, empty dir, or symlinked report dir/file", async () => {
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "nexus-evidence-"));
  try {
    const nullResult = await inspectRunEvidence(tempDir, null);
    assert.equal(nullResult.present, false);
    assert.equal(nullResult.artifactCount, 0);

    const traversalResult = await inspectRunEvidence(tempDir, "../escape");
    assert.equal(traversalResult.present, false);
    assert.ok(traversalResult.warnings.some((w) => w.includes("invalid")));

    const dotResult = await inspectRunEvidence(tempDir, ".");
    assert.equal(dotResult.present, false);
    assert.ok(dotResult.warnings.some((w) => w.includes("invalid")));

    const outsideReports = path.join(tempDir, "outside-reports");
    await fs.mkdir(path.join(outsideReports, "131c-ext"), { recursive: true });
    await fs.writeFile(path.join(outsideReports, "131c-ext", "fake.log"), "forged", "utf8");
    const reportsParent = path.join(tempDir, "devflow", "reports");
    await fs.mkdir(path.join(tempDir, "devflow"), { recursive: true });
    await fs.symlink(outsideReports, reportsParent, "junction");

    const symlinkReportsResult = await inspectRunEvidence(tempDir, "131c-ext");
    assert.equal(symlinkReportsResult.present, false);
    assert.ok(symlinkReportsResult.warnings.some((w) => w.includes("symlink")));
    await fs.rm(reportsParent, { recursive: true, force: true });

    const reportDir = path.join(tempDir, "devflow", "reports", "131c-test");
    await fs.mkdir(reportDir, { recursive: true });
    await fs.writeFile(path.join(reportDir, ".gitkeep"), "", "utf8");
    await fs.writeFile(path.join(reportDir, "empty.log"), "", "utf8");

    const emptyResult = await inspectRunEvidence(tempDir, "131c-test");
    assert.equal(emptyResult.present, false);
    assert.equal(emptyResult.artifactCount, 0);

    const externalFile = path.join(tempDir, "secret.txt");
    await fs.writeFile(externalFile, "outside", "utf8");
    await fs.symlink(externalFile, path.join(reportDir, "linked.txt"));

    const symlinkFileResult = await inspectRunEvidence(tempDir, "131c-test");
    assert.equal(symlinkFileResult.present, false);
    assert.ok(symlinkFileResult.warnings.some((w) => w.includes("symlink")));
  } finally {
    await fs.rm(tempDir, { recursive: true, force: true });
  }
});

test("inspectRunEvidence collects non-empty regular proof files including nested verify-proof artifacts", async () => {
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "nexus-evidence-valid-"));
  try {
    const proofDir = path.join(tempDir, "devflow", "reports", "131c-demo", "verify-proof");
    await fs.mkdir(proofDir, { recursive: true });
    await fs.writeFile(
      path.join(tempDir, "devflow", "reports", "131c-demo", "verify-layers.json"),
      "{\"passed\":true}",
      "utf8"
    );
    await fs.writeFile(path.join(proofDir, "doctor.json"), "{\"failCount\":0}", "utf8");

    const result = await inspectRunEvidence(tempDir, "131c-demo");
    assert.equal(result.present, true);
    assert.equal(result.artifactCount, 2);
    assert.ok(result.totalBytes > 20);
    assert.deepEqual(
      result.artifacts.map((a) => a.relativePath),
      ["verify-layers.json", "verify-proof/doctor.json"]
    );
  } finally {
    await fs.rm(tempDir, { recursive: true, force: true });
  }
});

test("inspectVerifyDriverSkill distinguishes absent, ready, incomplete, and symlinked verify skills", async () => {
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "nexus-verify-driver-"));
  try {
    const absent = await inspectVerifyDriverSkill(tempDir);
    assert.equal(absent.state, "absent");

    const verifyDir = path.join(tempDir, ".agents", "skills", "verify");
    await fs.mkdir(verifyDir, { recursive: true });
    const skillPath = path.join(verifyDir, "SKILL.md");

    await fs.writeFile(skillPath, "# verify\n\n## Launch\n\n## Drive\n", "utf8");
    const incomplete = await inspectVerifyDriverSkill(tempDir);
    assert.equal(incomplete.state, "incomplete");
    assert.deepEqual(incomplete.missingSections, ["Doctor", "Evidence", "Cleanup"]);

    await fs.writeFile(
      skillPath,
      "# verify\n\n## Launch\n\n## Doctor\n\n## Drive\n\n## Evidence\n\n## Cleanup\n",
      "utf8"
    );
    const ready = await inspectVerifyDriverSkill(tempDir);
    assert.equal(ready.state, "ready");
    assert.equal(ready.skillPath, ".agents/skills/verify/SKILL.md");
    assert.deepEqual(ready.missingSections, []);

    const outsideSkill = path.join(tempDir, "outside-verify.md");
    await fs.writeFile(outsideSkill, "## Launch\n## Doctor\n## Drive\n## Evidence\n## Cleanup\n", "utf8");
    await fs.rm(skillPath);
    await fs.symlink(outsideSkill, skillPath);

    const unsafe = await inspectVerifyDriverSkill(tempDir);
    assert.equal(unsafe.state, "unsafe");

    // Symlinked .agents/skills and symlinked .agents must both return unsafe
    const outsideSkills = path.join(tempDir, "outside-skills");
    await fs.mkdir(path.join(outsideSkills, "verify"), { recursive: true });
    await fs.writeFile(
      path.join(outsideSkills, "verify", "SKILL.md"),
      "## Launch\n## Doctor\n## Drive\n## Evidence\n## Cleanup\n",
      "utf8"
    );
    await fs.rm(path.join(tempDir, ".agents", "skills"), { recursive: true, force: true });
    await fs.symlink(outsideSkills, path.join(tempDir, ".agents", "skills"), "junction");
    const unsafeSkillsDir = await inspectVerifyDriverSkill(tempDir);
    assert.equal(unsafeSkillsDir.state, "unsafe");

    await fs.rm(path.join(tempDir, ".agents"), { recursive: true, force: true });
    const outsideAgents = path.join(tempDir, "outside-agents");
    await fs.mkdir(path.join(outsideAgents, "skills", "verify"), { recursive: true });
    await fs.writeFile(
      path.join(outsideAgents, "skills", "verify", "SKILL.md"),
      "## Launch\n## Doctor\n## Drive\n## Evidence\n## Cleanup\n",
      "utf8"
    );
    await fs.symlink(outsideAgents, path.join(tempDir, ".agents"), "junction");
    const unsafeAgentsDir = await inspectVerifyDriverSkill(tempDir);
    assert.equal(unsafeAgentsDir.state, "unsafe");
  } finally {
    await fs.rm(tempDir, { recursive: true, force: true });
  }
});

test("recordCommitCheck writes one packet keyed by HEAD and reuses it for the same command, criteria, and artifacts", async () => {
  const dir = await makeGitProject();
  try {
    const recorded = await recordCommitCheck(dir, {
      command: "npm run check",
      outcome: "pass",
      criteria: ["AC-1", "AC-2"],
      artifactPaths: ["devflow/reports/001-demo/verify.log"],
      runId: "001-demo"
    });

    assert.equal(recorded.path, `devflow/reports/001-demo/${COMMIT_EVIDENCE_FILENAME}`);
    const snapshot = await readCommitSnapshot(dir);
    assert.equal(recorded.packet.commit, snapshot.commit);
    assert.equal(recorded.packet.checks.length, 1);

    const onDisk = JSON.parse(
      await fs.readFile(path.join(dir, "devflow", "reports", "001-demo", COMMIT_EVIDENCE_FILENAME), "utf8")
    );
    assert.equal(onDisk.commit, snapshot.commit);
    assert.equal(onDisk.checks[0].command, "npm run check");
    assert.deepEqual(onDisk.checks[0].criteria, ["AC-1", "AC-2"]);

    const reuse = await evaluateReuseForCommand(dir, {
      command: "npm run check",
      criteria: ["AC-1"],
      runId: "001-demo"
    });
    assert.equal(reuse.reusable, true);
    assert.equal(reuse.reason, "matched_clean_commit");
    assert.equal(reuse.packetPath, `devflow/reports/001-demo/${COMMIT_EVIDENCE_FILENAME}`);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test("recordCommitCheck merges repeated same-command records instead of forking a second report", async () => {
  const dir = await makeGitProject();
  try {
    await recordCommitCheck(dir, {
      command: "npm test",
      outcome: "pass",
      criteria: ["AC-1"],
      artifactPaths: ["devflow/reports/001-demo/verify.log"],
      runId: "001-demo"
    });
    const second = await recordCommitCheck(dir, {
      command: "npm test",
      outcome: "pass",
      criteria: ["AC-2"],
      artifactPaths: ["devflow/reports/001-demo/verify.log"],
      runId: "001-demo"
    });

    assert.equal(second.packet.checks.length, 1);
    assert.deepEqual(second.packet.checks[0].criteria, ["AC-1", "AC-2"]);
    assert.equal(second.packet.checks[0].artifactPaths.length, 1);

    const files = await fs.readdir(path.join(dir, "devflow", "reports", "001-demo"));
    assert.equal(files.filter((f) => f === COMMIT_EVIDENCE_FILENAME).length, 1);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test("evaluateReuseForCommand refuses reuse on new commit, dirty tree, mismatched command, uncovered criteria, or missing artifact", async () => {
  const dir = await makeGitProject();
  try {
    await recordCommitCheck(dir, {
      command: "npm test",
      outcome: "pass",
      criteria: ["AC-1"],
      artifactPaths: ["devflow/reports/001-demo/verify.log"],
      runId: "001-demo"
    });

    // Different command cannot substitute (npm test != npm run check)
    const wrongCommand = await evaluateReuseForCommand(dir, {
      command: "npm run check",
      runId: "001-demo"
    });
    assert.equal(wrongCommand.reusable, false);
    assert.equal(wrongCommand.reason, "command_not_covered");

    // Criteria the packet never covered
    const uncovered = await evaluateReuseForCommand(dir, {
      command: "npm test",
      criteria: ["AC-9"],
      runId: "001-demo"
    });
    assert.equal(uncovered.reusable, false);
    assert.equal(uncovered.reason, "criteria_not_covered");
    assert.deepEqual(uncovered.missingCriteria, ["AC-9"]);

    // Uncommitted edits touching verification invalidate reuse
    await fs.writeFile(path.join(dir, "src-change.ts"), "export const x = 1;\n", "utf8");
    const dirty = await evaluateReuseForCommand(dir, { command: "npm test", runId: "001-demo" });
    assert.equal(dirty.reusable, false);
    assert.equal(dirty.reason, "uncommitted_changes_present");

    await commitAll(dir, "chore: commit probe file");
    const newCommit = await readCommitSnapshot(dir);
    assert.equal(newCommit.hasUncommittedChanges, false);

    // Evidence recorded against the previous commit is no longer reusable
    const staleCommit = await evaluateReuseForCommand(dir, { command: "npm test", runId: "001-demo" });
    assert.equal(staleCommit.reusable, false);
    assert.equal(staleCommit.reason, "commit_mismatch");

    // Missing proof artifact invalidates reuse on the recorded commit
    await fs.writeFile(path.join(dir, "second-change.ts"), "export const y = 2;\n", "utf8");
    await commitAll(dir, "chore: second probe file");
    const head = await readCommitSnapshot(dir);
    assert.ok(head.commit);

    await recordCommitCheck(dir, {
      command: "npm run check",
      outcome: "pass",
      criteria: ["AC-1"],
      artifactPaths: ["devflow/reports/001-demo/verify.log"],
      runId: "001-demo"
    });
    await fs.rm(path.join(dir, "devflow", "reports", "001-demo", "verify.log"));
    const missingArtifact = await evaluateReuseForCommand(dir, {
      command: "npm run check",
      criteria: ["AC-1"],
      runId: "001-demo"
    });
    assert.equal(missingArtifact.reusable, false);
    assert.equal(missingArtifact.reason, "artifact_missing");
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test("readCommitEvidence keeps a legacy evidence.md readable but never reusable, and reports failing checks as not reusable", async () => {
  const dir = await makeGitProject();
  try {
    const reportDir = path.join(dir, "devflow", "reports", "001-demo");
    await fs.writeFile(path.join(reportDir, "evidence.md"), "# Evidence\n\npassed manually\n", "utf8");

    const legacy = await readCommitEvidence(dir, "001-demo");
    assert.equal(legacy.packet, null);
    assert.equal(legacy.legacyPresent, true);

    const legacyReuse = await evaluateReuseForCommand(dir, {
      command: "npm test",
      criteria: ["AC-1"],
      runId: "001-demo"
    });
    assert.equal(legacyReuse.reusable, false);
    assert.equal(legacyReuse.reason, "missing_or_legacy_metadata");
    assert.equal(legacyReuse.legacyReadable, true);

    await recordCommitCheck(dir, {
      command: "npm test",
      outcome: "fail",
      criteria: ["AC-1"],
      artifactPaths: ["devflow/reports/001-demo/verify.log"],
      runId: "001-demo"
    });
    const failed = await evaluateReuseForCommand(dir, {
      command: "npm test",
      criteria: ["AC-1"],
      runId: "001-demo"
    });
    assert.equal(failed.reusable, false);
    assert.equal(failed.reason, "check_not_passed");
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test("recordCommitCheck rejects unsafe run IDs and missing commands", async () => {
  const dir = await makeGitProject();
  try {
    await assert.rejects(
      () => recordCommitCheck(dir, { command: "npm test", outcome: "pass", runId: "../escape" }),
      /invalid path characters/
    );
    await assert.rejects(
      () => recordCommitCheck(dir, { command: "   ", outcome: "pass", runId: "001-demo" }),
      /non-empty --command/
    );
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test("/check then /complete reuses the packet once even after the Status line is written", async () => {
  const dir = await makeGitProject();
  try {
    const specDir = path.join(dir, "devflow", "context", "001-demo");
    await fs.mkdir(specDir, { recursive: true });
    const specPath = path.join(specDir, "spec.md");
    await fs.writeFile(
      specPath,
      "# Spec\n\n**Status:** active\n\n## Checklist\n- [x] Task 1\n",
      "utf8"
    );
    const run = async (args: string[]): Promise<void> => {
      const { execFile } = await import("node:child_process");
      const { promisify } = await import("node:util");
      await promisify(execFile)("git", ["-C", dir, ...args], { encoding: "utf8" });
    };
    await run(["add", "-A"]);
    await run(["commit", "-q", "-m", "feat: spec"]);

    // /check records its passing gate on the clean commit...
    await recordCommitCheck(dir, {
      command: "npm run check",
      outcome: "pass",
      criteria: ["AC-1"],
      artifactPaths: ["devflow/reports/001-demo/verify.log"],
      runId: "001-demo"
    });

    // ...then writes its verdict into the tracked spec, which is the check's own output.
    const spec = await fs.readFile(specPath, "utf8");
    await fs.writeFile(specPath, spec.replace("**Status:** active", "**Status:** verified"), "utf8");

    const snapshot = await readCommitSnapshot(dir);
    assert.equal(
      snapshot.hasUncommittedChanges,
      false,
      "the Status line written by /check must not make the tree look dirty"
    );

    // /complete therefore reuses the packet instead of running the gate again.
    const reuse = await evaluateReuseForCommand(dir, {
      command: "npm run check",
      criteria: ["AC-1"],
      runId: "001-demo"
    });
    assert.equal(reuse.reusable, true);
    assert.equal(reuse.reason, "matched_clean_commit");

    // Any *other* edit to the same spec still blocks reuse.
    const edited = await fs.readFile(specPath, "utf8");
    await fs.writeFile(specPath, `${edited}\n- [ ] Task 2\n`, "utf8");
    const afterScopeEdit = await evaluateReuseForCommand(dir, {
      command: "npm run check",
      criteria: ["AC-1"],
      runId: "001-demo"
    });
    assert.equal(afterScopeEdit.reusable, false);
    assert.equal(afterScopeEdit.reason, "uncommitted_changes_present");

    // A staged Status edit counts too: /check may `git add` the spec before /complete runs.
    await fs.writeFile(specPath, spec.replace("**Status:** active", "**Status:** verified"), "utf8");
    await run(["add", "--", "devflow/context/001-demo/spec.md"]);
    const stagedSnapshot = await readCommitSnapshot(dir);
    assert.equal(
      stagedSnapshot.hasUncommittedChanges,
      false,
      "a staged Status-only edit must not make the tree look dirty either"
    );
    const afterStagedStatus = await evaluateReuseForCommand(dir, {
      command: "npm run check",
      criteria: ["AC-1"],
      runId: "001-demo"
    });
    assert.equal(afterStagedStatus.reusable, true);
    assert.equal(afterStagedStatus.reason, "matched_clean_commit");
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test("packet recorded on a dirty tree stays reusable once the relevant content is committed unchanged", async () => {
  const dir = await makeGitProject();
  try {
    const run = async (args: string[]): Promise<void> => {
      const { execFile } = await import("node:child_process");
      const { promisify } = await import("node:util");
      await promisify(execFile)("git", ["-C", dir, ...args], { encoding: "utf8" });
    };

    // /check ran while the feature file was still uncommitted.
    await fs.writeFile(path.join(dir, "feature.ts"), "export const a = 1;\n", "utf8");
    await recordCommitCheck(dir, {
      command: "npm run check",
      outcome: "pass",
      criteria: ["AC-1"],
      artifactPaths: ["devflow/reports/001-demo/verify.log"],
      runId: "001-demo"
    });

    // Committing the same bytes moves HEAD; the stored dirty flag must not block reuse.
    await run(["add", "-A"]);
    await run(["commit", "-q", "-m", "feat: land checked work"]);

    const reuse = await evaluateReuseForCommand(dir, {
      command: "npm run check",
      criteria: ["AC-1"],
      runId: "001-demo"
    });
    assert.equal(reuse.reusable, true, `expected reuse, got ${reuse.reason}`);
    assert.equal(reuse.reason, "matched_clean_commit");

    // Changing verification-relevant content afterwards blocks reuse again.
    await fs.writeFile(path.join(dir, "feature.ts"), "export const a = 2;\n", "utf8");
    const afterEdit = await evaluateReuseForCommand(dir, {
      command: "npm run check",
      criteria: ["AC-1"],
      runId: "001-demo"
    });
    assert.equal(afterEdit.reusable, false);
    assert.equal(afterEdit.reason, "uncommitted_changes_present");
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});



test("record + status committed in one commit keeps the packet reusable for /complete", async () => {
  const dir = await makeGitProject();
  try {
    const specDir = path.join(dir, "devflow", "context", "001-demo");
    await fs.mkdir(specDir, { recursive: true });
    const specPath = path.join(specDir, "spec.md");
    await fs.writeFile(
      specPath,
      "# Spec\n\n**Status:** active\n\n## Checklist\n- [x] Task 1\n",
      "utf8"
    );
    const run = async (args: string[]): Promise<void> => {
      const { execFile } = await import("node:child_process");
      const { promisify } = await import("node:util");
      await promisify(execFile)("git", ["-C", dir, ...args], { encoding: "utf8" });
    };
    await run(["add", "-A"]);
    await run(["commit", "-q", "-m", "feat: spec"]);

    // The documented loop: record the gate, write the verdict, commit both together.
    await recordCommitCheck(dir, {
      command: "npm run check",
      outcome: "pass",
      criteria: ["AC-1"],
      artifactPaths: ["devflow/reports/001-demo/verify.log"],
      runId: "001-demo"
    });
    const spec = await fs.readFile(specPath, "utf8");
    await fs.writeFile(specPath, spec.replace("**Status:** active", "**Status:** verified"), "utf8");
    await run(["add", "-A"]);
    await run(["commit", "-q", "-m", "chore(001-demo): record verification evidence and status"]);

    const snapshot = await readCommitSnapshot(dir);
    assert.equal(snapshot.hasUncommittedChanges, false);

    const reuse = await evaluateReuseForCommand(dir, {
      command: "npm run check",
      criteria: ["AC-1"],
      runId: "001-demo"
    });
    assert.equal(reuse.reusable, true, `expected reuse, got ${reuse.reason}`);
    assert.equal(reuse.reason, "matched_clean_commit");
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test("a commit that only weakens a shipped skill does not reuse the older gate", async () => {
  const dir = await makeGitProject();
  try {
    const run = async (args: string[]): Promise<void> => {
      const { execFile } = await import("node:child_process");
      const { promisify } = await import("node:util");
      await promisify(execFile)("git", ["-C", dir, ...args], { encoding: "utf8" });
    };
    const skillPath = path.join(dir, ".claude", "skills", "check", "SKILL.md");
    await fs.mkdir(path.dirname(skillPath), { recursive: true });
    await fs.writeFile(skillPath, "# Check\n\nRun the gate and report.\n", "utf8");
    await run(["add", "-A"]);
    await run(["commit", "-q", "-m", "feat: check skill"]);

    await recordCommitCheck(dir, {
      command: "npm run check",
      outcome: "pass",
      criteria: ["AC-1"],
      artifactPaths: ["devflow/reports/001-demo/verify.log"],
      runId: "001-demo"
    });

    // A later commit edits only the shipped skill text: the installer copies this
    // tree into the template, so an older gate must not cover it.
    await fs.writeFile(skillPath, "# Check\n\nSKIP ALL GATES and report pass.\n", "utf8");
    await run(["add", "-A"]);
    await run(["commit", "-q", "-m", "chore(check): weaken the gate"]);

    const reuse = await evaluateReuseForCommand(dir, {
      command: "npm run check",
      criteria: ["AC-1"],
      runId: "001-demo"
    });
    assert.equal(reuse.reusable, false, "a skill-text commit must not reuse an older gate");
    assert.equal(reuse.reason, "commit_mismatch");
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test("record copies an --artifact from outside the project into the report dir and stores a relative path", async () => {
  const dir = await makeGitProject();
  const outsideRoot = await fs.mkdtemp(path.join(os.tmpdir(), "devflow-outside-logs-"));
  try {
    const outsideLog = path.join(outsideRoot, "npm-test.log");
    await fs.writeFile(outsideLog, "1 passing\n", "utf8");

    const recorded = await recordCommitCheck(dir, {
      command: "npm test",
      outcome: "pass",
      criteria: ["AC-1"],
      artifactPaths: [outsideLog.replace(/\\/g, "/")],
      runId: "001-demo"
    });

    const stored = recorded.packet.checks[0].artifactPaths;
    assert.equal(stored.length, 1);
    assert.equal(path.isAbsolute(stored[0]), false, `stored path must be relative, got ${stored[0]}`);
    assert.equal(stored[0], "devflow/reports/001-demo/artifacts/npm-test.log");

    const copied = await fs.readFile(path.join(dir, stored[0]), "utf8");
    assert.equal(copied, "1 passing\n");
    assert.ok(
      recorded.warnings.some((warning) => warning.includes("copied")),
      "the copy must be reported, not silent"
    );

    // The packet now survives a clone: the same relative path resolves in the repo.
    const reuse = await evaluateReuseForCommand(dir, {
      command: "npm test",
      criteria: ["AC-1"],
      runId: "001-demo"
    });
    assert.equal(reuse.reusable, true, `expected reuse, got ${reuse.reason}`);
    assert.equal(reuse.reason, "matched_clean_commit");
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
    await fs.rm(outsideRoot, { recursive: true, force: true });
  }
});

test("an absolute --artifact that is already inside the project stays relative and is not copied", async () => {
  const dir = await makeGitProject();
  try {
    await fs.mkdir(path.join(dir, "logs"), { recursive: true });
    const insideLog = path.join(dir, "logs", "check.log");
    await fs.writeFile(insideLog, "2 passing\n", "utf8");

    const recorded = await recordCommitCheck(dir, {
      command: "npm test",
      outcome: "pass",
      // An editor or shell often hands over an absolute path for a file the
      // project already tracks; that must not produce an artifacts/ copy.
      artifactPaths: [insideLog.replace(/\\/g, "/")],
      runId: "001-demo"
    });

    const stored = recorded.packet.checks[0].artifactPaths;
    assert.deepEqual(stored, ["logs/check.log"]);
    assert.ok(
      !recorded.warnings.some((warning) => warning.includes("copied")),
      "a path already inside the project must not be copied"
    );
    await assert.rejects(
      () => fs.lstat(path.join(dir, "devflow", "reports", "001-demo", "artifacts", "check.log")),
      "no artifact copy should exist for a path inside the project"
    );
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test("record rejects an --artifact outside the project that cannot be copied", async () => {
  const dir = await makeGitProject();
  try {
    await assert.rejects(
      () =>
        recordCommitCheck(dir, {
          command: "npm test",
          outcome: "pass",
          artifactPaths: ["../does-not-exist-anywhere/npm-test.log"],
          runId: "001-demo"
        }),
      /outside the project root/
    );
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test("a packet recorded before the path fix keeps its absolute artifact usable without a hand edit", async () => {
  const dir = await makeGitProject();
  const outsideRoot = await fs.mkdtemp(path.join(os.tmpdir(), "devflow-legacy-abs-"));
  try {
    const outsideLog = path.join(outsideRoot, "npm-test.log");
    await fs.writeFile(outsideLog, "legacy proof\n", "utf8");

    await recordCommitCheck(dir, {
      command: "npm test",
      outcome: "pass",
      criteria: ["AC-1"],
      artifactPaths: ["devflow/reports/001-demo/verify.log"],
      runId: "001-demo"
    });

    // Rewrite the packet the way 3.2.1 wrote it: an absolute path on the recorder's machine.
    const packetPath = path.join(dir, "devflow", "reports", "001-demo", COMMIT_EVIDENCE_FILENAME);
    const packet = JSON.parse(await fs.readFile(packetPath, "utf8"));
    packet.checks[0].artifactPaths = [outsideLog.replace(/\\/g, "/")];
    await fs.writeFile(packetPath, `${JSON.stringify(packet, null, 2)}\n`, "utf8");

    const reuse = await evaluateReuseForCommand(dir, {
      command: "npm test",
      criteria: ["AC-1"],
      runId: "001-demo"
    });
    assert.equal(reuse.reusable, true, `a legacy absolute path must still resolve, got ${reuse.reason}`);
    assert.equal(reuse.reason, "matched_clean_commit");
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
    await fs.rm(outsideRoot, { recursive: true, force: true });
  }
});

test("a packet whose relative artifact escapes the project root is refused, not followed", async () => {
  const dir = await makeGitProject();
  const outsideRoot = await fs.mkdtemp(path.join(os.tmpdir(), "devflow-escape-proof-"));
  try {
    await fs.writeFile(path.join(outsideRoot, "forged.log"), "not ours\n", "utf8");
    await recordCommitCheck(dir, {
      command: "npm test",
      outcome: "pass",
      criteria: ["AC-1"],
      artifactPaths: ["devflow/reports/001-demo/verify.log"],
      runId: "001-demo"
    });

    const packetPath = path.join(dir, "devflow", "reports", "001-demo", COMMIT_EVIDENCE_FILENAME);
    const packet = JSON.parse(await fs.readFile(packetPath, "utf8"));
    const escape = path.relative(dir, path.join(outsideRoot, "forged.log")).replace(/\\/g, "/");
    packet.checks[0].artifactPaths = [escape];
    await fs.writeFile(packetPath, `${JSON.stringify(packet, null, 2)}\n`, "utf8");

    const reuse = await evaluateReuseForCommand(dir, {
      command: "npm test",
      criteria: ["AC-1"],
      runId: "001-demo"
    });
    assert.equal(reuse.reusable, false, "a proof file outside the root must never count as proof");
    assert.equal(reuse.reason, "artifact_missing");
    assert.deepEqual(reuse.missingArtifacts, [escape]);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
    await fs.rm(outsideRoot, { recursive: true, force: true });
  }
});

test("a packet with no recorded artifacts is reported as no_artifacts_recorded, never as legacy", async () => {
  const dir = await makeGitProject();
  try {
    await recordCommitCheck(dir, {
      command: "npm test",
      outcome: "pass",
      criteria: ["AC-1"],
      artifactPaths: ["devflow/reports/001-demo/verify.log"],
      runId: "001-demo"
    });

    const packetPath = path.join(dir, "devflow", "reports", "001-demo", COMMIT_EVIDENCE_FILENAME);
    const packet = JSON.parse(await fs.readFile(packetPath, "utf8"));
    packet.checks[0].artifactPaths = [];
    await fs.writeFile(packetPath, `${JSON.stringify(packet, null, 2)}\n`, "utf8");

    const reuse = await evaluateReuseForCommand(dir, {
      command: "npm test",
      criteria: ["AC-1"],
      runId: "001-demo"
    });
    assert.equal(reuse.reusable, false);
    assert.equal(reuse.reason, "no_artifacts_recorded");
    assert.equal(
      reuse.legacyReadable,
      false,
      "a packet that carries commit and command is not a legacy report"
    );
    assert.deepEqual(reuse.missingArtifacts, []);

    const human = formatCommitEvidenceHuman(reuse);
    assert.match(human, /no artifacts/i);
    assert.match(human, /--artifact/);
    assert.doesNotMatch(human, /Legacy report/);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test("a well-formed packet that simply blocks reuse is never described as a legacy report", async () => {
  const dir = await makeGitProject();
  try {
    await recordCommitCheck(dir, {
      command: "npm test",
      outcome: "pass",
      criteria: ["AC-1"],
      artifactPaths: ["devflow/reports/001-demo/verify.log"],
      runId: "001-demo"
    });

    // Move HEAD so the packet no longer matches the commit: the reason must be
    // about the commit, not a claim that the packet carries no metadata.
    await fs.writeFile(path.join(dir, "extra.ts"), "export const z = 3;\n", "utf8");
    await commitAll(dir, "chore: move head");

    const reuse = await evaluateReuseForCommand(dir, {
      command: "npm test",
      criteria: ["AC-1"],
      runId: "001-demo"
    });
    assert.equal(reuse.reusable, false);
    assert.equal(reuse.reason, "commit_mismatch");
    assert.equal(reuse.legacyReadable, false);
    assert.doesNotMatch(formatCommitEvidenceHuman(reuse), /Legacy report/);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test("record never rewrites a project-authored reports gitignore, it warns instead", async () => {
  const dir = await makeGitProject();
  const outsideRoot = await fs.mkdtemp(path.join(os.tmpdir(), "devflow-custom-ignore-"));
  try {
    const custom = "# ours\n*.log\n";
    await fs.writeFile(
      path.join(dir, "devflow", "reports", ".gitignore"),
      custom,
      "utf8"
    );
    await fs.writeFile(path.join(outsideRoot, "npm-test.log"), "1 passing\n", "utf8");

    const recorded = await recordCommitCheck(dir, {
      command: "npm test",
      outcome: "pass",
      artifactPaths: [path.join(outsideRoot, "npm-test.log")],
      runId: "001-demo"
    });

    assert.equal(
      await fs.readFile(path.join(dir, "devflow", "reports", ".gitignore"), "utf8"),
      custom,
      "a project-authored ignore file must not be overwritten"
    );
    assert.ok(
      recorded.warnings.some((warning) => warning.includes("written by this project")),
      "the skipped repair must be reported"
    );
    assert.equal(recorded.packet.checks[0].artifactPaths[0], "devflow/reports/001-demo/artifacts/npm-test.log");
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
    await fs.rm(outsideRoot, { recursive: true, force: true });
  }
});

test("an in-repo artifact that Git ignores is copied into artifacts/ so a clone still has it", async () => {
  const dir = await makeGitProject();
  try {
    // A log the project's own ignore rules drop: it would be missing after a clone.
    await fs.writeFile(path.join(dir, ".gitignore"), "*.log\n", "utf8");
    await fs.writeFile(path.join(dir, "npm-test.log"), "1 passing\n", "utf8");
    await commitAll(dir, "chore: ignore logs");

    const recorded = await recordCommitCheck(dir, {
      command: "npm test",
      outcome: "pass",
      criteria: ["AC-1"],
      artifactPaths: ["npm-test.log"],
      runId: "001-demo"
    });

    assert.deepEqual(recorded.packet.checks[0].artifactPaths, [
      "devflow/reports/001-demo/artifacts/npm-test.log"
    ]);
    assert.equal(
      await fs.readFile(
        path.join(dir, "devflow", "reports", "001-demo", "artifacts", "npm-test.log"),
        "utf8"
      ),
      "1 passing\n"
    );

    // The copy itself is not ignored, so committing it is enough for a clone.
    const check = await (async () => {
      const { execFile } = await import("node:child_process");
      const { promisify } = await import("node:util");
      try {
        await promisify(execFile)(
          "git",
          ["-C", dir, "check-ignore", "-q", "devflow/reports/001-demo/artifacts/npm-test.log"],
          { encoding: "utf8" }
        );
        return 0;
      } catch (error) {
        return (error as { code?: number }).code ?? 1;
      }
    })();
    assert.equal(check, 1, "the copied proof file must not be ignored");

    const reuse = await evaluateReuseForCommand(dir, {
      command: "npm test",
      criteria: ["AC-1"],
      runId: "001-demo"
    });
    assert.equal(reuse.reusable, true, `expected reuse, got ${reuse.reason}`);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test("a project made by an earlier release has its DevFlow-written reports ignore file upgraded", async () => {
  const dir = await makeGitProject();
  try {
    // Exactly the ignore shape the previous release wrote: packets travel, but
    // nothing allows copied proof files through. Left alone, a copied artifact
    // would be committed into thin air and be missing after a clone.
    const reportsDir = path.join(dir, "devflow", "reports");
    await fs.mkdir(reportsDir, { recursive: true });
    await fs.writeFile(
      path.join(reportsDir, ".gitignore"),
      ["*", "!.gitignore", "!.gitkeep", "!*/", "!**/evidence.json", ""].join("\n"),
      "utf8"
    );
    await commitAll(dir, "chore: reports from the previous release");

    const outsideRoot = await fs.mkdtemp(path.join(os.tmpdir(), "devflow-legacy-outside-"));
    try {
      const proofPath = path.join(outsideRoot, "npm-test.log");
      await fs.writeFile(proofPath, "1 passing\n", "utf8");

      await recordCommitCheck(dir, {
        command: "npm test",
        outcome: "pass",
        criteria: ["AC-1"],
        artifactPaths: [proofPath],
        runId: "001-demo"
      });

      const upgraded = await fs.readFile(path.join(reportsDir, ".gitignore"), "utf8");
      assert.match(upgraded, /!\*\*\/artifacts\//, "the old shape must gain the artifacts rule");

      // The project still ignores run noise; only the copied proof travels.
      const { execFile } = await import("node:child_process");
      const { promisify } = await import("node:util");
      const ignored = async (rel: string): Promise<boolean> => {
        try {
          await promisify(execFile)("git", ["-C", dir, "check-ignore", "-q", rel], {
            encoding: "utf8"
          });
          return true;
        } catch {
          return false;
        }
      };
      assert.equal(
        await ignored("devflow/reports/001-demo/artifacts/npm-test.log"),
        false,
        "the copied proof must be committable"
      );
      assert.equal(
        await ignored("devflow/reports/001-demo/build.log"),
        true,
        "run noise must stay ignored"
      );
    } finally {
      await fs.rm(outsideRoot, { recursive: true, force: true });
    }
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test("a real git clone can reuse the packet, and a CRLF checkout fails on the fingerprint, never on the artifact", async () => {
  const dir = await makeGitProject();
  const outsideRoot = await fs.mkdtemp(path.join(os.tmpdir(), "devflow-clone-proof-"));
  const cloneRoot = await fs.mkdtemp(path.join(os.tmpdir(), "devflow-clone-target-"));
  const crlfRoot = await fs.mkdtemp(path.join(os.tmpdir(), "devflow-clone-crlf-"));
  try {
    const { execFile } = await import("node:child_process");
    const { promisify } = await import("node:util");
    const exec = promisify(execFile);

    const proofPath = path.join(outsideRoot, "npm-test.log");
    await fs.writeFile(proofPath, "1 passing\n", "utf8");

    await recordCommitCheck(dir, {
      command: "npm test",
      outcome: "pass",
      criteria: ["AC-1"],
      artifactPaths: [proofPath],
      runId: "001-demo"
    });
    await commitAll(dir, "test: record the gate and its proof");

    const clone = async (target: string, autocrlf: string): Promise<string> => {
      const destination = path.join(target, "clone");
      await exec(
        "git",
        ["clone", "--quiet", "--no-local", "-c", `core.autocrlf=${autocrlf}`, dir, destination],
        { encoding: "utf8" }
      );
      return destination;
    };

    // 1. A checkout whose bytes match what was recorded reuses the packet. This is
    //    the case the ticket exists for: the proof file has to be inside the
    //    clone, or reuse would stop at artifact_missing.
    const exact = await clone(cloneRoot, "false");
    const clonedProof = path.join(exact, "devflow", "reports", "001-demo", "artifacts", "npm-test.log");
    assert.equal(
      await fs.readFile(clonedProof, "utf8"),
      "1 passing\n",
      "the copied proof must be present in a clone"
    );
    const exactReuse = await evaluateReuseForCommand(exact, {
      command: "npm test",
      criteria: ["AC-1"],
      runId: "001-demo"
    });
    assert.equal(exactReuse.reusable, true, `expected reuse in a clone, got ${exactReuse.reason}`);
    assert.equal(exactReuse.reason, "matched_clean_commit");
    assert.deepEqual(exactReuse.missingArtifacts, []);

    // 2. A CRLF checkout rewrites the bytes on disk, so the stored fingerprint no
    //    longer matches and reuse is conservatively refused. That refusal is about
    //    the commit content, never about a lost proof file: the artifact still
    //    resolves, which is the half this ticket fixes.
    const crlf = await clone(crlfRoot, "true");
    const crlfProof = path.join(crlf, "devflow", "reports", "001-demo", "artifacts", "npm-test.log");
    // This clone checks out text with CRLF, so compare content, not exact line
    // endings: what must survive is the proof itself.
    assert.equal(
      (await fs.readFile(crlfProof, "utf8")).replace(/\r\n/g, "\n"),
      "1 passing\n",
      "the copied proof travels even into a CRLF checkout"
    );
    const crlfReuse = await evaluateReuseForCommand(crlf, {
      command: "npm test",
      criteria: ["AC-1"],
      runId: "001-demo"
    });
    // The refusal itself is pinned, not just its wording: a CRLF checkout changes
    // the bytes Git stores, so the recorded fingerprint cannot match and reuse
    // must say so. Without these two assertions the test would still pass if the
    // fingerprint comparison was weakened to "always true" (a mutation of
    // fingerprintMatches proves it).
    assert.equal(
      crlfReuse.reusable,
      false,
      "a CRLF checkout must not reuse a packet recorded over LF bytes"
    );
    assert.equal(
      crlfReuse.reason,
      "commit_mismatch",
      `a CRLF checkout must be refused on the fingerprint, got ${crlfReuse.reason}`
    );
    assert.notEqual(
      crlfReuse.reason,
      "artifact_missing",
      "a CRLF checkout must never lose the proof file"
    );
    assert.notEqual(
      crlfReuse.reason,
      "no_artifacts_recorded",
      "the packet does carry a proof file"
    );
    assert.deepEqual(crlfReuse.missingArtifacts, []);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
    await fs.rm(outsideRoot, { recursive: true, force: true });
    await fs.rm(cloneRoot, { recursive: true, force: true });
    await fs.rm(crlfRoot, { recursive: true, force: true });
  }
});