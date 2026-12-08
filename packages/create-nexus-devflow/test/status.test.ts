import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test, { type TestContext } from "node:test";
import { promisify } from "node:util";
import { parseArgs } from "../bin/create-nexus-devflow.js";
import { formatHumanStatus, readProjectStatus, classifyWorkEvidence } from "../lib/status.js";
import { parseIdeasContent } from "../lib/ideas.js";

const execFileAsync = promisify(execFile);

test("parseArgs parses status and install command options correctly", () => {
  const options1 = parseArgs(["status"]);
  assert.equal(options1.command, "status");
  assert.equal(options1.json, false);

  const options2 = parseArgs(["status", "--json", "--target", "./test-app"]);
  assert.equal(options2.command, "status");
  assert.equal(options2.json, true);
  assert.equal(options2.target, "./test-app");

  const options3 = parseArgs(["install", "-y"]);
  assert.equal(options3.command, "install");
  assert.equal(options3.target, ".");
  assert.equal(options3.yes, true);

  const options4 = parseArgs(["install", "./custom-dir", "-y"]);
  assert.equal(options4.command, "install");
  assert.equal(options4.target, "./custom-dir");
  assert.equal(options4.yes, true);

  assert.throws(() => parseArgs(["dashboard"]), /removed.*status.*mcp/i);
  assert.throws(() => parseArgs(["ui"]), /removed.*status.*mcp/i);
  assert.throws(() => parseArgs(["studio"]), /removed.*status.*mcp/i);
});

test("readProjectStatus and formatHumanStatus work with Pure Multi-Run task context", async () => {
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "nexus-test-status-3pillars-"));
  try {
    const taskDir = path.join(tempDir, "devflow", "context", "021-categorized-history-and-clean-living-spec-architecture");
    await fs.mkdir(taskDir, { recursive: true });
    await fs.mkdir(path.join(tempDir, ".agents", "skills"), { recursive: true });
    await fs.writeFile(path.join(tempDir, "AGENTS.md"), "# DevFlow Instructions");

    await fs.writeFile(
      path.join(taskDir, "findings.md"),
      `
# Findings Ledger
### QA-001 [P2] unverified - Minor UI layout shift
`
    );

    // Active spec in task workspace
    await fs.writeFile(
      path.join(taskDir, "spec.md"),
      `
# Feature: 021-categorized-history-and-clean-living-spec-architecture
**Status:** In Progress
**Running ID:** \`021-categorized-history-and-clean-living-spec-architecture\`

## Implementation Steps
- [x] Step 1: Initial setup
- [ ] Step 2: Implement core logic
`
    );

    const status = await readProjectStatus(tempDir);
    assert.equal(status.schemaVersion, 1);
    assert.equal(status.currentWork.state, "active");
    assert.equal(status.currentWork.completed, 1);
    assert.equal(status.currentWork.total, 2);
    assert.equal(status.currentWork.remaining, 1);
    assert.equal(status.findings.total, 1);

    const humanOutput = formatHumanStatus(status, { color: false });
    assert.ok(humanOutput.includes("Nexus-DevFlow Status"));
    assert.ok(humanOutput.includes("021-categorized-history"));
    assert.ok(humanOutput.includes("1/2 complete"));
  } finally {
    await fs.rm(tempDir, { recursive: true, force: true });
  }
});

test("readProjectStatus returns idle on clean workspace without active tasks", async () => {
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "nexus-test-status-idle-"));
  try {
    await fs.mkdir(path.join(tempDir, "devflow", "context"), { recursive: true });
    await fs.mkdir(path.join(tempDir, ".agents", "skills"), { recursive: true });
    await fs.writeFile(path.join(tempDir, "AGENTS.md"), "# DevFlow Instructions");

    const status = await readProjectStatus(tempDir);
    assert.equal(status.currentWork.state, "idle");
    assert.equal(status.currentWork.completed, 0);
    assert.equal(status.currentWork.total, 0);
    assert.equal(status.nextAction.command, "/devflow-mode");
  } finally {
    await fs.rm(tempDir, { recursive: true, force: true });
  }
});

test("readProjectStatus routes idle workspace to /feature when guided spec-first config is active", async () => {
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "nexus-test-status-guided-"));
  try {
    await fs.mkdir(path.join(tempDir, "devflow", "context"), { recursive: true });
    await fs.mkdir(path.join(tempDir, ".agents", "skills"), { recursive: true });
    await fs.writeFile(path.join(tempDir, "AGENTS.md"), "# DevFlow Instructions");
    await fs.writeFile(
      path.join(tempDir, "devflow", "config.json"),
      JSON.stringify({ schemaVersion: 1, execution: { autoApproveSpec: false } }),
      "utf8"
    );

    const status = await readProjectStatus(tempDir);
    assert.equal(status.currentWork.state, "idle");
    assert.equal(status.nextAction.command, "/feature");

    await fs.writeFile(
      path.join(tempDir, "devflow", "config.json"),
      JSON.stringify({ schemaVersion: 1, workflow: { stepReview: "every" } }),
      "utf8"
    );
    const stepReviewStatus = await readProjectStatus(tempDir);
    assert.equal(stepReviewStatus.nextAction.command, "/feature");
  } finally {
    await fs.rm(tempDir, { recursive: true, force: true });
  }
});

test("parseIdeasContent parses pending and archived ideas correctly", () => {
  const sampleMarkdown = `# 💡 DevFlow Idea Inbox & Backlog

## 📌 Pending Ideas

### [IDEA-001] Test Idea One
- **บันทึกเมื่อ**: 2026-08-20
- **ไอเดียตั้งต้น**: Test detail
- **AI Feasibility & Tech**: High Feasibility
- **สถานะ**: Pending

---

### [IDEA-002] Test Idea Two
- **บันทึกเมื่อ**: 2026-08-21
- **สถานะ**: Pending

---

## 📦 Archived / Shipped Ideas

### [IDEA-000] Shipped Idea
- **สถานะ**: Claimed
`;

  const ideas = parseIdeasContent(sampleMarkdown);

  assert.equal(ideas.totalPending, 2);
  assert.equal(ideas.totalArchived, 1);
  assert.equal(ideas.pending[0].id, "IDEA-001");
  assert.equal(ideas.pending[0].title, "Test Idea One");
  assert.equal(ideas.pending[0].feasibility, "High Feasibility");
  assert.equal(ideas.pending[1].id, "IDEA-002");
});

test("parseArgs parses idea, findings, doctor, and archive subcommands correctly", () => {
  const ideaAdd = parseArgs(["idea", "add", "My new idea", "--title", "Custom Title"]);
  assert.equal(ideaAdd.command, "idea");
  assert.equal(ideaAdd.subcommandAction, "add");
  assert.equal(ideaAdd.subcommandArg, "My new idea");
  assert.equal(ideaAdd.ideaTitle, "Custom Title");

  const ideasList = parseArgs(["ideas", "list", "--json"]);
  assert.equal(ideasList.command, "ideas");
  assert.equal(ideasList.subcommandAction, "list");
  assert.equal(ideasList.json, true);

  const findingsBlockers = parseArgs(["findings", "--blockers"]);
  assert.equal(findingsBlockers.command, "findings");
  assert.equal(findingsBlockers.blockersOnly, true);

  const findingsResolve = parseArgs(["findings", "resolve", "BUG-123", "--status", "accepted"]);
  assert.equal(findingsResolve.command, "findings");
  assert.equal(findingsResolve.subcommandAction, "resolve");
  assert.equal(findingsResolve.subcommandArg, "BUG-123");
  assert.equal(findingsResolve.findingStatus, "accepted");

  const doctorFix = parseArgs(["doctor", "--fix"]);
  assert.equal(doctorFix.command, "doctor");
  assert.equal(doctorFix.fix, true);

  const archiveStats = parseArgs(["archive", "stats"]);
  assert.equal(archiveStats.command, "archive");
  assert.equal(archiveStats.subcommandAction, "stats");
  assert.equal(archiveStats.statsOnly, true);

  const checkGateStrict = parseArgs(["check-gate", "--strict", "--json"]);
  assert.equal(checkGateStrict.command, "check-gate");
  assert.equal(checkGateStrict.strict, true);
  assert.equal(checkGateStrict.json, true);

  const hookInstall = parseArgs(["hook", "install", "pre-push"]);
  assert.equal(hookInstall.command, "hook");
  assert.equal(hookInstall.subcommandAction, "install");
  assert.equal(hookInstall.hookType, "pre-push");

  const findingsAdd = parseArgs([
    "findings",
    "add",
    "Hardcoded API Key",
    "--severity",
    "P0",
    "--location",
    "src/config.ts:10",
    "--id",
    "SEC-001"
  ]);
  assert.equal(findingsAdd.command, "findings");
  assert.equal(findingsAdd.subcommandAction, "add");
  assert.equal(findingsAdd.subcommandArg, "Hardcoded API Key");
  assert.equal(findingsAdd.findingSeverity, "P0");
  assert.equal(findingsAdd.findingLocation, "src/config.ts:10");
  assert.equal(findingsAdd.findingId, "SEC-001");

  const hookUninstall = parseArgs(["hook", "uninstall"]);
  assert.equal(hookUninstall.command, "hook");
  assert.equal(hookUninstall.subcommandAction, "uninstall");

  const skillAddExtra = parseArgs(["skill", "add", "browseros-neo"]);
  assert.equal(skillAddExtra.command, "skill");
  assert.equal(skillAddExtra.subcommandAction, "add");
  assert.equal(skillAddExtra.subcommandArg, "browseros-neo");

  assert.throws(() => parseArgs(["swarm"]), /has been removed/);
  assert.throws(() => parseArgs(["graph"]), /has been removed/);
  assert.throws(() => parseArgs(["slice"]), /has been removed/);
  assert.throws(() => parseArgs(["drift"]), /has been removed/);
  assert.throws(() => parseArgs(["reconcile"]), /has been removed/);
  assert.throws(() => parseArgs(["skill", "add", "--recommended"]), /has been removed/);
  // `skill restore` was retired on purpose (see bin/create-nexus-devflow.ts); the
  // old assertion here only survived because the process died earlier in this
  // test, so tests 4-15 never ran.
  assert.throws(() => parseArgs(["skill", "restore"]), /has been removed/);
});

test("readProjectStatus prioritizes current-stage.md Root Switch and calculates nextAction", async () => {
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "nexus-test-status-switch-"));
  try {
    await fs.mkdir(path.join(tempDir, "devflow", "context", "040-dashboard-parity"), { recursive: true });
    await fs.mkdir(path.join(tempDir, ".agents", "skills"), { recursive: true });
    await fs.writeFile(path.join(tempDir, "AGENTS.md"), "# DevFlow Instructions");

    await fs.writeFile(
      path.join(tempDir, "devflow", "context", "current-stage.md"),
      `# Current Stage
- Active Running ID: 040-dashboard-parity
- Track: feature
- Current Stage: check (Ready for /complete)
- Next Action: /complete 040-dashboard-parity
`
    );

    await fs.writeFile(
      path.join(tempDir, "devflow", "context", "040-dashboard-parity", "spec.md"),
      `# [040-dashboard-parity] Feature: Dashboard Parity
**Status:** Ready
`
    );

    const status = await readProjectStatus(tempDir);
    assert.equal(status.nextAction.command, "/complete 040-dashboard-parity");
    assert.equal(status.currentWork.type, "feature");
  } finally {
    await fs.rm(tempDir, { recursive: true, force: true });
  }
});

test("readProjectStatus auto-detects active fast-track spec from task workspace", async () => {
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "nexus-test-status-autodetect-"));
  try {
    const taskDir = path.join(tempDir, "devflow", "context", "041-test-feature");
    await fs.mkdir(taskDir, { recursive: true });
    await fs.mkdir(path.join(tempDir, ".agents", "skills"), { recursive: true });
    await fs.writeFile(path.join(tempDir, "AGENTS.md"), "# DevFlow Instructions");

    await fs.writeFile(
      path.join(taskDir, "stage.md"),
      `# Current Stage
- Active Running ID: 041-test-feature
- Track: fast
- Current Stage: implement
`
    );

    await fs.writeFile(
      path.join(taskDir, "spec.md"),
      `# Feature: 041-test-feature
- [ ] Task 1
- [ ] Task 2
`
    );

    const status = await readProjectStatus(tempDir);
    assert.equal(status.currentWork.state, "active");
    assert.match(status.nextAction.command || "", /^\/implement/);
  } finally {
    await fs.rm(tempDir, { recursive: true, force: true });
  }
});

test("readProjectStatus identifies multi-run active spec queue in devflow/context/{xxx-slug}/", async () => {
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "nexus-test-status-multirun-"));
  try {
    await fs.mkdir(path.join(tempDir, "devflow", "context", "012-core"), { recursive: true });
    await fs.mkdir(path.join(tempDir, "devflow", "context", "013-kanban"), { recursive: true });
    await fs.mkdir(path.join(tempDir, ".agents", "skills"), { recursive: true });
    await fs.writeFile(path.join(tempDir, "AGENTS.md"), "# DevFlow Instructions");

    await fs.writeFile(
      path.join(tempDir, "devflow", "context", "012-core", "spec.md"),
      "# 📐 [012-core] Core Module\n\n## 3. Implementation Checklist\n- [x] Step 1\n- [ ] Step 2\n"
    );
    await fs.writeFile(
      path.join(tempDir, "devflow", "context", "013-kanban", "spec.md"),
      "# 📐 [013-kanban] Kanban UI\n\n## 3. Implementation Checklist\n- [ ] Step 1\n"
    );

    const status = await readProjectStatus(tempDir);
    assert.equal(status.activeRuns.length, 2);
    assert.equal(status.activeRuns[0].runId, "012-core");
    assert.equal(status.activeRuns[1].runId, "013-kanban");

    const human = formatHumanStatus(status, { color: false });
    assert.ok(human.includes("Spec Queue"));
    assert.ok(human.includes("2 active"));
    assert.ok(human.includes("012-core, 013-kanban"));
  } finally {
    await fs.rm(tempDir, { recursive: true, force: true });
  }
});

test("readProjectStatus propagates review verdict and freshness into the completion gate", async (t) => {
  const fixture = await createReviewedProject(t, "001-reviewed-status");

  const status = await readProjectStatus(fixture.root);
  assert.equal(status.review.state, "passed");
  assert.equal(status.review.verdict, "passed");
  assert.equal(status.review.checkResult, "passed");
  assert.equal(status.review.freshness, "current");
  assert.deepEqual(status.review.warnings, []);
  assert.equal(status.completion.state, "ready");

  const human = formatHumanStatus(status, { color: false });
  assert.match(human, /Review\s+passed, verdict passed, check passed, freshness current/);

  await fs.appendFile(fixture.specPath, "\n- drift after review\n", "utf8");
  const staleStatus = await readProjectStatus(fixture.root);
  assert.equal(staleStatus.review.freshness, "stale");
  assert.equal(staleStatus.completion.state, "blocked");
  assert.ok(staleStatus.completion.blockers.includes("independent review receipt is stale"));
});

test("readProjectStatus associates an independent review summary with every active run", async (t) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "nexus-test-status-run-reviews-"));
  t.after(async () => fs.rm(root, { recursive: true, force: true }));
  await fs.mkdir(path.join(root, ".agents", "skills"), { recursive: true });
  await fs.writeFile(path.join(root, "AGENTS.md"), "# DevFlow Instructions\n", "utf8");

  const runs = [
    { id: "011-changes", state: "changes-requested" as const, check: "failed" as const },
    { id: "012-passed", state: "passed" as const, check: "passed" as const }
  ];
  for (const run of runs) {
    const runDir = path.join(root, "devflow", "context", run.id);
    const spec = `# [${run.id}] Review association\n\n- [x] Complete\n`;
    await fs.mkdir(runDir, { recursive: true });
    await fs.writeFile(path.join(runDir, "spec.md"), spec, "utf8");
    await fs.writeFile(path.join(runDir, "findings.md"), "# Findings\n", "utf8");
    await fs.writeFile(
      path.join(runDir, "review.md"),
      reviewRecord(run.state, run.check, "a".repeat(40), "b".repeat(40), createHash("sha256").update(spec).digest("hex")),
      "utf8"
    );
  }

  const status = await readProjectStatus(root);
  assert.equal(status.activeRuns.length, 2);
  assert.equal(status.activeRuns[0]?.review.state, "changes-requested");
  assert.equal(status.activeRuns[0]?.review.verdict, "changes-requested");
  assert.equal(status.activeRuns[0]?.review.checkResult, "failed");
  assert.equal(status.activeRuns[1]?.review.state, "passed");
  assert.equal(status.activeRuns[1]?.review.verdict, "passed");
});

async function createReviewedProject(
  t: TestContext,
  runId: string
): Promise<{ root: string; specPath: string }> {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "nexus-test-status-reviewed-"));
  t.after(async () => fs.rm(root, { recursive: true, force: true }));
  const runDir = path.join(root, "devflow", "context", runId);
  const specPath = path.join(runDir, "spec.md");
  const spec = `# [${runId}] Reviewed status\n\n**Status:** Ready\n\n- [x] Complete\n`;

  await fs.mkdir(path.join(root, ".agents", "skills"), { recursive: true });
  await fs.mkdir(runDir, { recursive: true });
  await fs.writeFile(path.join(root, "AGENTS.md"), "# DevFlow Instructions\n", "utf8");
  await fs.writeFile(
    path.join(root, "devflow", "config.json"),
    JSON.stringify({ schemaVersion: 1, qualityGates: { regular: { independentReview: "always" } } }),
    "utf8"
  );

  await runGit(root, ["init", "-b", "main"]);
  await runGit(root, ["config", "user.name", "DevFlow Test"]);
  await runGit(root, ["config", "user.email", "test@nexus-devflow.local"]);
  await runGit(root, ["add", "."]);
  await runGit(root, ["commit", "-m", "chore: initialize project"]);
  const base = await runGit(root, ["rev-parse", "HEAD"]);

  await runGit(root, ["checkout", "-b", `feature/${runId}`]);
  await fs.writeFile(specPath, spec, "utf8");
  await fs.writeFile(path.join(runDir, "findings.md"), "# Findings\n", "utf8");
  await fs.writeFile(
    path.join(runDir, "stage.md"),
    `# Current Stage\n- Active Running ID: ${runId}\n- Track: fast\n- Current Stage: check (Passed - Ready for /complete)\n- Next Action: /complete ${runId}\n`,
    "utf8"
  );
  await runGit(root, ["add", "."]);
  await runGit(root, ["commit", "-m", "feat: add reviewed work"]);
  const target = await runGit(root, ["rev-parse", "HEAD"]);
  const specHash = createHash("sha256").update(spec).digest("hex");
  await fs.writeFile(
    path.join(runDir, "review.md"),
    reviewRecord("passed", "passed", target, base, specHash),
    "utf8"
  );

  return { root, specPath };
}

function reviewRecord(
  state: "changes-requested" | "passed",
  checkResult: "failed" | "passed",
  target: string,
  base: string,
  specHash: string
): string {
  return `# Independent Review

**Status:** ${state}
**Target commit:** ${target}
**Base commit:** ${base}
**Base ref:** main
**Spec hash:** ${specHash}
**Prepared by:** codex
**Builder model:** builder-model
**Requested reviewer:** claude
**Requested model:** claude-opus
**Requested at:** 2026-09-01T00:00:00.000Z
**Workflow:** regular
**Check required:** yes
**Reviewer adapter:** claude
**Reviewer model:** claude-opus
**Reviewer context:** fresh session
**Reviewed at:** 2026-09-01T00:10:00.000Z
**Scope:** current
**Lenses:** quality, security, performance, tests
**Verdict:** ${state}
**Check result:** ${checkResult}

## Commands
Command evidence.

## Evidence
Review evidence.

## Findings
Finding evidence.

## Remaining risk
No remaining risk.
`;
}

async function runGit(root: string, args: string[]): Promise<string> {
  const result = await execFileAsync("git", ["-C", root, ...args], { encoding: "utf8" });
  return result.stdout.trim();
}

test("classifyWorkEvidence correctly detects status verification and record faults", () => {
  const dummyWork = (status: string | null) => ({
    state: "active" as const,
    type: "feature" as const,
    title: "Test",
    status,
    runId: "001-test",
    completed: 1,
    remaining: 0,
    total: 1,
    nextStep: null,
    buildPlanItem: null,
    steps: [],
    warnings: []
  });

  const emptyFindings = {
    total: 0,
    byStatus: { unverified: 0, open: 0, fixed: 0, closed: 0, accepted: 0, invalid: 0 },
    items: [],
    blockers: [],
    warnings: []
  };

  const verified = classifyWorkEvidence(dummyWork("verified"), emptyFindings);
  assert.equal(verified.verification, "verified");
  assert.equal(verified.recordFaults.length, 0);

  const failed = classifyWorkEvidence(dummyWork("verification failed"), emptyFindings);
  assert.equal(failed.verification, "failed");
  assert.equal(failed.recordFaults.length, 0);

  const incomplete = classifyWorkEvidence(dummyWork("verification incomplete"), emptyFindings);
  assert.equal(incomplete.verification, "incomplete");
  assert.equal(incomplete.recordFaults.length, 0);

  const missing = classifyWorkEvidence(dummyWork("in progress"), emptyFindings);
  assert.equal(missing.verification, "missing");
  assert.equal(missing.recordFaults.length, 0);

  const malformedReview = {
    state: "malformed" as const,
    freshness: "unknown" as const,
    targetCommit: null,
    baseCommit: null,
    baseRef: null,
    specHash: null,
    specSnapshot: null,
    preparedBy: null,
    builderModel: null,
    requestedReviewer: null,
    requestedModel: null,
    requestedExecution: null,
    requestedAt: null,
    workflow: null,
    checkRequired: null,
    reviewerAdapter: null,
    reviewerModel: null,
    reviewerContext: null,
    actualExecution: null,
    reviewedAt: null,
    scope: null,
    lenses: [],
    verdict: null,
    checkResult: null,
    warnings: [{ code: "malformed_review" as const, message: "malformed" }]
  };

  const reviewFault = classifyWorkEvidence(dummyWork("verified"), emptyFindings, malformedReview);
  assert.equal(reviewFault.verification, "verified");
  assert.equal(reviewFault.recordFaults.length, 1);
  assert.equal(reviewFault.recordFaults[0]?.blocker, "independent review record is malformed");

  const findingsWithWarning = {
    ...emptyFindings,
    warnings: [{ code: "malformed_findings" as const, message: "Malformed findings record." }]
  };
  const findingsFault = classifyWorkEvidence(dummyWork("verified"), findingsWithWarning);
  assert.equal(findingsFault.recordFaults.length, 1);
  assert.equal(findingsFault.recordFaults[0]?.blocker, "findings record is malformed");
});

test("readProjectStatus blocks ready completion and suggests implement on verification failed", async () => {
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "nexus-test-status-failed-"));
  try {
    const taskDir = path.join(tempDir, "devflow", "context", "002-test-failed");
    await fs.mkdir(taskDir, { recursive: true });
    await fs.mkdir(path.join(tempDir, ".agents", "skills"), { recursive: true });
    await fs.writeFile(path.join(tempDir, "AGENTS.md"), "# DevFlow Instructions");
    await fs.writeFile(path.join(taskDir, "findings.md"), "# Findings\n");

    await fs.writeFile(
      path.join(taskDir, "spec.md"),
      `# Feature: 002-test-failed\n**Status:** verification failed\n- [x] Step 1\n`
    );

    const status = await readProjectStatus(tempDir);
    assert.equal(status.completion.state, "blocked");
    assert.ok(status.completion.blockers.includes("verification failed"));
    assert.equal(status.nextAction.command, "/implement");
    assert.equal(status.health, "warning");
  } finally {
    await fs.rm(tempDir, { recursive: true, force: true });
  }
});

test("readProjectStatus blocks completion and suggests doctor on findings fault", async () => {
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "nexus-test-status-fault-"));
  try {
    const taskDir = path.join(tempDir, "devflow", "context", "003-test-fault");
    await fs.mkdir(taskDir, { recursive: true });
    await fs.mkdir(path.join(tempDir, ".agents", "skills"), { recursive: true });
    await fs.writeFile(path.join(tempDir, "AGENTS.md"), "# DevFlow Instructions");
    await fs.writeFile(path.join(taskDir, "findings.md"), "### F-01 [P1] invalid-status - Test\n");

    await fs.writeFile(
      path.join(taskDir, "spec.md"),
      `# Feature: 003-test-fault\n**Status:** verified\n- [x] Step 1\n`
    );

    const status = await readProjectStatus(tempDir);
    assert.equal(status.completion.state, "blocked");
    assert.ok(status.completion.blockers.includes("findings record is malformed"));
    assert.equal(status.nextAction.command, "/devflow-help doctor");
  } finally {
    await fs.rm(tempDir, { recursive: true, force: true });
  }
});

test("readProjectStatus handles Multi-Run slug fallback, ignores AC checkboxes, respects when-sensitive, and routes un-onboarded idle repos to /onboard", async () => {
  const idleDir = await fs.mkdtemp(path.join(os.tmpdir(), "nexus-test-status-idle-onboard-"));
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "nexus-test-status-v3-regressions-"));
  try {
    await fs.mkdir(path.join(idleDir, "devflow", "context"), { recursive: true });
    await fs.mkdir(path.join(idleDir, ".agents", "skills"), { recursive: true });
    await fs.writeFile(
      path.join(idleDir, "AGENTS.md"),
      "# Project\n\n<!-- devflow:onboarding-required -->\n",
      "utf8"
    );

    const idleStatus = await readProjectStatus(idleDir);
    assert.equal(idleStatus.currentWork.state, "idle");
    assert.equal(idleStatus.nextAction.command, "/onboard");

    await fs.mkdir(path.join(tempDir, "devflow", "context"), { recursive: true });
    await fs.mkdir(path.join(tempDir, ".agents", "skills"), { recursive: true });
    await fs.writeFile(path.join(tempDir, "AGENTS.md"), "# Project\n", "utf8");
    await runGit(tempDir, ["init", "-b", "main"]);
    await runGit(tempDir, ["config", "user.name", "DevFlow Test"]);
    await runGit(tempDir, ["config", "user.email", "test@nexus-devflow.local"]);
    await runGit(tempDir, ["add", "."]);
    await runGit(tempDir, ["commit", "-m", "chore: init"]);
    await runGit(tempDir, ["checkout", "-b", "feature/001-filter-notes"]);
    const taskDir = path.join(tempDir, "devflow", "context", "001-filter-notes");
    await fs.mkdir(taskDir, { recursive: true });
    await fs.writeFile(
      path.join(taskDir, "spec.md"),
      [
        "# Feature: [001-filter-notes] Filter notes by tag",
        "",
        "> **Status**: Verified",
        "",
        "## 1. Specification & Scope",
        "### 1.4 Acceptance Criteria",
        "- [ ] **AC-1**: Filter matches exact tag",
        "",
        "## 3. Implementation Checklist",
        "- [x] Task 1: Add filter helper",
        "",
        "## 4. Verification Evidence Matrix",
        "### Axis 2: Spec Fidelity",
        "- [ ] **AC-1**: Verified by tests"
      ].join("\n"),
      "utf8"
    );

    const activeStatus = await readProjectStatus(tempDir);
    assert.equal(activeStatus.currentWork.state, "active");
    assert.equal(activeStatus.currentWork.runId, "001-filter-notes");
    assert.equal(activeStatus.currentWork.status, "Verified");
    assert.equal(activeStatus.currentWork.completed, 1);
    assert.equal(activeStatus.currentWork.total, 1);
    assert.equal(activeStatus.currentWork.remaining, 0);
    assert.equal(activeStatus.activeRuns[0]?.completedTasks, 1);
    assert.equal(activeStatus.activeRuns[0]?.totalTasks, 1);
    assert.equal(activeStatus.activeRuns[0]?.remainingTasks, 0);
    assert.equal(activeStatus.activeRuns[0]?.status, "verified");
    assert.equal(activeStatus.warnings.some((w) => w.code === "completed_steps_not_released"), false);
    assert.equal(activeStatus.health, "ok");
    assert.deepEqual(activeStatus.completion.blockers, []);
    assert.equal(activeStatus.completion.state, "ready");
    assert.equal(activeStatus.nextAction.command, "/complete");

    // UTF-8 BOM tolerance for config.json and spec.md
    await fs.writeFile(
      path.join(tempDir, "devflow", "config.json"),
      `\uFEFF${JSON.stringify({ schemaVersion: 1, qualityGates: { regular: { check: "always" } } })}`,
      "utf8"
    );
    await fs.writeFile(
      path.join(taskDir, "spec.md"),
      `\uFEFF# Feature: [001-filter-notes] Filter notes by tag\n\n> **Status**: Verified\n\n## 3. Implementation Checklist\n- [x] Task 1: Done\n`,
      "utf8"
    );
    const bomStatus = await readProjectStatus(tempDir);
    assert.equal(bomStatus.configuration.state, "project");
    assert.equal(bomStatus.currentWork.state, "active");
    assert.equal(bomStatus.completion.state, "ready");
  } finally {
    await fs.rm(idleDir, { recursive: true, force: true });
    await fs.rm(tempDir, { recursive: true, force: true });
  }
});

test("an un-onboarded repo that already archived a run or recorded a packet is not sent to /onboard", async () => {
  const historyDir = await fs.mkdtemp(path.join(os.tmpdir(), "nexus-test-status-onboard-history-"));
  const packetDir = await fs.mkdtemp(path.join(os.tmpdir(), "nexus-test-status-onboard-packet-"));
  const emptyDir = await fs.mkdtemp(path.join(os.tmpdir(), "nexus-test-status-onboard-empty-"));
  try {
    // 1. Marker still present, but a feature was already archived.
    await fs.mkdir(path.join(historyDir, "devflow", "context"), { recursive: true });
    await fs.mkdir(path.join(historyDir, ".agents", "skills"), { recursive: true });
    await fs.mkdir(path.join(historyDir, "devflow", "history", "features"), { recursive: true });
    await fs.writeFile(
      path.join(historyDir, "AGENTS.md"),
      "# Project\n\n<!-- devflow:onboarding-required -->\n",
      "utf8"
    );
    await fs.writeFile(
      path.join(historyDir, "devflow", "history", "features", "001-greet-function.md"),
      "# Feature: 001-greet-function\n**Status:** archived\n",
      "utf8"
    );

    const historyStatus = await readProjectStatus(historyDir);
    assert.equal(historyStatus.currentWork.state, "idle");
    assert.notEqual(
      historyStatus.nextAction.command,
      "/onboard",
      "an archived run must not leave /onboard as the first next action"
    );

    // 2. Marker still present, but an Evidence Packet was recorded.
    await fs.mkdir(path.join(packetDir, "devflow", "context"), { recursive: true });
    await fs.mkdir(path.join(packetDir, ".agents", "skills"), { recursive: true });
    await fs.mkdir(path.join(packetDir, "devflow", "reports", "001-greet-function"), {
      recursive: true
    });
    await fs.writeFile(
      path.join(packetDir, "AGENTS.md"),
      "# Project\n\n<!-- devflow:onboarding-required -->\n",
      "utf8"
    );
    await fs.writeFile(
      path.join(packetDir, "devflow", "reports", "001-greet-function", "evidence.json"),
      JSON.stringify({ commit: "abc", checks: [] }),
      "utf8"
    );

    const packetStatus = await readProjectStatus(packetDir);
    assert.notEqual(
      packetStatus.nextAction.command,
      "/onboard",
      "a recorded Evidence Packet must not leave /onboard as the first next action"
    );

    // 3. Marker present and no run artifacts at all still routes to /onboard.
    await fs.mkdir(path.join(emptyDir, "devflow", "context"), { recursive: true });
    await fs.mkdir(path.join(emptyDir, ".agents", "skills"), { recursive: true });
    await fs.mkdir(path.join(emptyDir, "devflow", "history", "features"), { recursive: true });
    await fs.mkdir(path.join(emptyDir, "devflow", "reports"), { recursive: true });
    await fs.writeFile(
      path.join(emptyDir, "AGENTS.md"),
      "# Project\n\n<!-- devflow:onboarding-required -->\n",
      "utf8"
    );

    const emptyStatus = await readProjectStatus(emptyDir);
    assert.equal(emptyStatus.nextAction.command, "/onboard");
  } finally {
    await fs.rm(historyDir, { recursive: true, force: true });
    await fs.rm(packetDir, { recursive: true, force: true });
    await fs.rm(emptyDir, { recursive: true, force: true });
  }
});
