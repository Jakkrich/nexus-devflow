import assert from "node:assert/strict";
import fsSync from "node:fs";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { ProjectStatusEngine } from "../lib/project-status-engine.js";
import { runOverviewStamp } from "../lib/overview-integrity.js";

const repoRoot = path.resolve(import.meta.dirname, "../../..");
const agentsSkillsRoot = path.join(repoRoot, ".agents", "skills");
const routingPath = path.join(agentsSkillsRoot, "devflow-mode", "reference", "routing.md");

function readSkill(rel: string): string {
  return fsSync.readFileSync(path.join(agentsSkillsRoot, rel), "utf8");
}

function baseConfig(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    schemaVersion: 1,
    workflow: { role: "full", stepReview: "feature", checkpointCommits: "disabled" },
    git: { featureBranchPrefix: "feature/", fixBranchPrefix: "fix/", rollbackBranchPrefix: "rollback/" },
    verification: { logicTests: "when-configured", uiEvidence: "when-available" },
    review: { independentExecution: "automatic" },
    execution: { tier: "auto", autoApproveSpec: true, autoCommitFeatureBranch: true },
    delivery: { gate: "option-a-evidence-packet" },
    qualityGates: {
      regular: { specCheck: "manual", audit: "manual", independentReview: "when-sensitive", check: "manual", tryGuide: "manual" },
      continuous: { specCheck: "manual", audit: "manual", independentReview: "when-sensitive", check: "manual", tryGuide: "manual" }
    },
    continuous: { maxFeatures: null, maxRepairAttempts: 2, finalIntegrationAudit: false },
    ...overrides
  };
}

async function makeProject(
  specBody?: string,
  configOverrides: Record<string, unknown> = {}
): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "devflow-routing-"));
  const git = async (args: string[]): Promise<void> => {
    const { execFile } = await import("node:child_process");
    const { promisify } = await import("node:util");
    await promisify(execFile)("git", ["-C", dir, ...args], { encoding: "utf8" });
  };
  await git(["init", "-q"]);
  await git(["config", "user.email", "routing@example.com"]);
  await git(["config", "user.name", "Routing"]);
  await fs.mkdir(path.join(dir, "devflow", "context"), { recursive: true });
  await fs.writeFile(path.join(dir, "AGENTS.md"), "# AGENTS\n\n## Proportional engineering\n\nBuild for requirements.\n", "utf8");
  await fs.writeFile(
    path.join(dir, "devflow", "config.json"),
    JSON.stringify(baseConfig(configOverrides), null, 2),
    "utf8"
  );
  await fs.writeFile(path.join(dir, "devflow", "build-plan.md"), "- [ ] 133b Demo feature\n", "utf8");
  await fs.writeFile(
    path.join(dir, "devflow", "project-plan.md"),
    "# Project Plan\n\n## Vision\n\nDeterministic delivery workflow with shared routing between help and mode.\n\n## Architecture\n\nTypeScript CLI plus Markdown skills verified by the three-layer gate.\n\n## Requirements\n\nShared next-action routing, read-only help, unchanged legacy entry points.\n",
    "utf8"
  );
  await fs.writeFile(path.join(dir, "devflow", "context", "project-overview.md"), "# Overview\n", "utf8");

  if (specBody) {
    const runDir = path.join(dir, "devflow", "context", "133b-demo");
    await fs.mkdir(runDir, { recursive: true });
    await fs.writeFile(path.join(runDir, "spec.md"), specBody, "utf8");
  }
  await git(["add", "-A"]);
  await git(["commit", "-q", "-m", "chore: routing fixture"]);
  // Stamp a real fingerprint so the overview precondition does not mask other rows.
  await runOverviewStamp(dir);
  return dir;
}

async function nextActionOf(dir: string): Promise<{ command: string | null; reason: string }> {
  const status = await new ProjectStatusEngine(dir).getStatus();
  return status.nextAction;
}

test("routing.md is the single home of the next-action rules", () => {
  const routing = readSkill("devflow-mode/reference/routing.md");
  for (const section of [
    "## 1. Preconditions",
    "## 2. Active run",
    "## 3. No active run",
    "## 4. Spec Workbench signals",
    "## 5. Stop / human-decision rows"
  ]) {
    assert.ok(routing.includes(section), `routing.md missing: ${section}`);
  }

  const callers = ["devflow-help/SKILL.md", "devflow-mode/SKILL.md", "devflow-mode/playbooks/feature.md"];
  for (const rel of callers) {
    assert.match(readSkill(rel), /routing\.md/, `${rel} must point at routing.md`);
  }

  const help = readSkill("devflow-help/SKILL.md");
  assert.doesNotMatch(help, /Pick one exact next action in order:/);
  assert.doesNotMatch(help, /Spec-Ahead \/ Multi-Run Grooming/);
  assert.match(help, /\.\.\/devflow-mode\/reference\/routing\.md/);

  const mode = readSkill("devflow-mode/SKILL.md");
  assert.match(mode, /One Routing Rule Set/);
  assert.match(mode, /reference\/routing\.md/);
});

test("case 1 — no spec yet, autonomous config routes both commands to /devflow-mode", async () => {
  const dir = await makeProject();
  try {
    const action = await nextActionOf(dir);
    assert.equal(action.command, "/devflow-mode");
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test("case 2 — guided config (stepReview every) routes to /feature before any spec", async () => {
  const dir = await makeProject(undefined, {
    workflow: { role: "full", stepReview: "every", checkpointCommits: "disabled" }
  });
  try {
    const action = await nextActionOf(dir);
    assert.equal(action.command, "/feature");
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test("case 3 — active spec with unchecked steps routes to /implement with the run id", async () => {
  const spec = "# Spec 133b\n\n**Status:** active\n\n## Checklist\n- [x] Task 1\n- [ ] Task 2\n";
  const dir = await makeProject(spec);
  try {
    const action = await nextActionOf(dir);
    assert.ok(action.command?.startsWith("/implement"), `got ${action.command}`);
    assert.match(action.command ?? "", /133b-demo/);
    assert.match(action.reason, /Task 2|Resume/);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test("case 4 — implementation done but unverified routes to /check", async () => {
  const spec = "# Spec 133b\n\n**Status:** active\n\n## Checklist\n- [x] Task 1\n- [x] Task 2\n";
  const dir = await makeProject(spec);
  try {
    const action = await nextActionOf(dir);
    assert.equal(action.command, "/check");
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test("case 5 — failing check routes back to /implement", async () => {
  const spec = "# Spec 133b\n\n**Status:** verification failed\n\n## Checklist\n- [x] Task 1\n";
  const dir = await makeProject(spec);
  try {
    const action = await nextActionOf(dir);
    assert.equal(action.command, "/implement");
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test("case 6 — verified work with clean gates routes to /complete", async () => {
  const spec = "# Spec 133b\n\n**Status:** verified\n\n## Checklist\n- [x] Task 1\n";
  const dir = await makeProject(spec);
  try {
    await fs.writeFile(
      path.join(dir, "devflow", "reports", "133b-demo", "verify.log"),
      "PASS\n",
      "utf8"
    ).catch(async () => {
      await fs.mkdir(path.join(dir, "devflow", "reports", "133b-demo"), { recursive: true });
      await fs.writeFile(path.join(dir, "devflow", "reports", "133b-demo", "verify.log"), "PASS\n", "utf8");
    });
    const action = await nextActionOf(dir);
    assert.equal(action.command, "/complete");
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test("case 7 — invalid config is caught by routing preconditions (doctor), not guessed", async () => {
  const dir = await makeProject(undefined, { execution: { engine: "auto", tier: "auto" } });
  try {
    const status = await new ProjectStatusEngine(dir).getStatus();
    assert.notEqual(status.configuration.state, "project");
    assert.equal(status.nextAction.command, "/devflow-help doctor");
    assert.match(status.nextAction.reason, /invalid/i);
    const routing = readSkill("devflow-mode/reference/routing.md");
    assert.match(routing, /`\/devflow-help doctor`[\s\S]{0,200}?human must fix the file/);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test("case 8 — missing or stale overview routes to /overview before any idle stage", async () => {
  const missing = await makeProject();
  try {
    await fs.rm(path.join(missing, "devflow", "context", "project-overview.md"));
    const action = await nextActionOf(missing);
    assert.equal(action.command, "/overview");
    assert.match(action.reason, /overview/i);

    const routing = readSkill("devflow-mode/reference/routing.md");
    assert.match(routing, /`\/overview`/);
    assert.match(routing, /prose-only/);
  } finally {
    await fs.rm(missing, { recursive: true, force: true });
  }

  // An active run keeps priority over a stale overview: the work is what matters.
  const active = await makeProject("# Spec\n\n**Status:** active\n\n## Checklist\n- [x] Task 1\n- [ ] Task 2\n");
  try {
    const action = await nextActionOf(active);
    assert.ok(action.command?.startsWith("/implement"), `got ${action.command}`);
  } finally {
    await fs.rm(active, { recursive: true, force: true });
  }
});
