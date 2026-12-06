import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { checkSkillBudgets } from "../check-skill-budgets.mjs";

const repoRoot = path.resolve(import.meta.dirname, "../..");
const agentsSkillsRoot = path.join(repoRoot, ".agents", "skills");

function collectSkillMarkdownFiles(...rootDirs: string[]): string[] {
  const results: string[] = [];
  for (const rootDir of rootDirs) {
    if (!fs.existsSync(rootDir)) continue;
    for (const entry of fs.readdirSync(rootDir, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const skillDir = path.join(rootDir, entry.name);
      const skillMd = path.join(skillDir, "SKILL.md");
      if (fs.existsSync(skillMd)) {
        results.push(skillMd);
      }
      for (const sub of ["reference", "references"]) {
        const refDir = path.join(skillDir, sub);
        if (fs.existsSync(refDir)) {
          for (const refEntry of fs.readdirSync(refDir)) {
            if (refEntry.endsWith(".md")) {
              results.push(path.join(refDir, refEntry));
            }
          }
        }
      }
    }
  }
  return results;
}

const extrasSkillsRoot = path.join(repoRoot, "extras", "skills");

test("skills (including extras) do not leak developer local file:///d:/ paths", () => {
  const leaks: string[] = [];
  for (const file of collectSkillMarkdownFiles(agentsSkillsRoot, extrasSkillsRoot)) {
    const content = fs.readFileSync(file, "utf8");
    if (/file:\/\/\/[a-z]:\//i.test(content)) {
      leaks.push(path.relative(repoRoot, file));
    }
  }
  assert.deepEqual(leaks, [], `Found local drive URL leaks in: ${leaks.join(", ")}`);
});

test("skills (including extras) do not reference phantom /design or defuddle commands", () => {
  const leaks: string[] = [];
  for (const file of collectSkillMarkdownFiles(agentsSkillsRoot, extrasSkillsRoot)) {
    const content = fs.readFileSync(file, "utf8");
    if (/\/design\s+\{REQ-ID\}/.test(content) || /\bdefuddle\b/.test(content)) {
      leaks.push(path.relative(repoRoot, file));
    }
  }
  assert.deepEqual(leaks, [], `Phantom commands found in: ${leaks.join(", ")}`);
});

test("read-only and lightweight skills do not require blocking First action run-state writes", () => {
  const nonBlockingSkills = [
    "audit",
    "debug",
    "discovery",
    "prototype"
  ];
  const extrasSkillsRoot = path.join(repoRoot, "extras", "skills");
  const offenders: string[] = [];
  for (const skill of nonBlockingSkills) {
    for (const base of [agentsSkillsRoot, extrasSkillsRoot]) {
      const file = path.join(base, skill, "SKILL.md");
      if (!fs.existsSync(file)) continue;
      const content = fs.readFileSync(file, "utf8");
      if (/\*\*First action:\*\*/.test(content)) {
        offenders.push(path.relative(repoRoot, file));
      }
    }
  }
  assert.deepEqual(offenders, [], `Blocking First action found in: ${offenders.join(", ")}`);
});

test("contextual help protocol uses lightweight chat markdown without mandatory HTML/SVG playbooks", () => {
  const helpProtocol = fs.readFileSync(
    path.join(repoRoot, "devflow", "reference", "help-playbook-protocol.md"),
    "utf8"
  );
  assert.doesNotMatch(helpProtocol, /playbooks\/\{skill\}\.html/);
  assert.doesNotMatch(helpProtocol, /Real Diagram Mandate/);

  const codingStandards = fs.readFileSync(
    path.join(repoRoot, "devflow", "context", "coding-standards.md"),
    "utf8"
  );
  assert.doesNotMatch(codingStandards, /every playbook/i);
});

test("agent-bundle.manifest.json does not hardcode browseros-neo in skill_contracts", () => {
  const manifest = JSON.parse(
    fs.readFileSync(path.join(repoRoot, "agent-bundle.manifest.json"), "utf8")
  ) as { skill_contracts?: Record<string, string[]> };

  const offenders: string[] = [];
  for (const [skill, tokens] of Object.entries(manifest.skill_contracts ?? {})) {
    if (tokens.includes("browseros-neo")) {
      offenders.push(skill);
    }
  }
  assert.deepEqual(offenders, [], `browseros-neo hardcoded in skill_contracts: ${offenders.join(", ")}`);
});

test("overview skill guards npm run overview behind project package.json presence", () => {
  const overview = fs.readFileSync(path.join(agentsSkillsRoot, "overview", "SKILL.md"), "utf8");
  assert.match(overview, /package\.json.*overview|overview.*script/is);
  assert.match(overview, /project-overview-template\.md/);
  assert.doesNotMatch(overview, /^Run:\s*\r?\n\r?\n```bash\r?\nnpm run overview\r?\n```/m);
});

test("skills (including extras) use consistent npx nexus-devflow skill add/update CLI command", () => {
  const inconsistent: string[] = [];
  for (const file of collectSkillMarkdownFiles(agentsSkillsRoot, extrasSkillsRoot)) {
    const content = fs.readFileSync(file, "utf8");
    if (/npx\s+(?:@jakkrichm\/)?create-nexus-devflow\s+skill\s+(?:add|update)/.test(content)) {
      inconsistent.push(path.relative(repoRoot, file));
    }
  }
  assert.deepEqual(inconsistent, [], `Inconsistent skill CLI in: ${inconsistent.join(", ")}`);
});

test("115c & 131b core skills expose Adaptive /feature, 2-Track /debug, devflow-help, and devflow-mode", () => {
  const feature = fs.readFileSync(path.join(agentsSkillsRoot, "feature", "SKILL.md"), "utf8");
  assert.match(feature, /--preview/);
  assert.match(feature, /Adaptive Pre-Flight Clarification/i);

  const debug = fs.readFileSync(path.join(agentsSkillsRoot, "debug", "SKILL.md"), "utf8");
  assert.match(debug, /Track A/i);
  assert.match(debug, /Track B/i);

  const devflowHelp = fs.readFileSync(path.join(agentsSkillsRoot, "devflow-help", "SKILL.md"), "utf8");
  assert.match(devflowHelp, /doctor/);
  assert.match(devflowHelp, /Legacy Command Routing/i);

  const devflowMode = fs.readFileSync(path.join(agentsSkillsRoot, "devflow-mode", "SKILL.md"), "utf8");
  assert.match(devflowMode, /--all/);
  assert.match(devflowMode, /autonomous-queue\.md/);
  assert.match(devflowMode, /--all.*alone never merges/i);
  assert.doesNotMatch(devflowMode, /with `--all` or `--merge`/);
  assert.doesNotMatch(devflowMode, /(?<![\w.])\/try(?![-\w])/);

  const autonomousQueue = fs.readFileSync(
    path.join(agentsSkillsRoot, "devflow-mode", "playbooks", "autonomous-queue.md"),
    "utf8"
  );
  assert.match(autonomousQueue, /without `--merge`/i);
  assert.match(autonomousQueue, /With `--merge`/);
  assert.doesNotMatch(autonomousQueue, /when `--merge` or `--all` is active/i);
  assert.doesNotMatch(autonomousQueue, /With `--merge` or `--all`/i);

  // Single Evidence Packet per commit must be wired into /check and /complete.
  const verifyRef = fs.readFileSync(
    path.join(agentsSkillsRoot, "check", "reference", "verify.md"),
    "utf8"
  );
  assert.match(verifyRef, /evidence\.json/);
  assert.match(verifyRef, /npx nexus-devflow evidence record/);
  assert.match(verifyRef, /npx nexus-devflow evidence reuse/);
  assert.match(verifyRef, /npm test` cannot substitute for `npm run check/i);

  const completeSkill = fs.readFileSync(path.join(agentsSkillsRoot, "complete", "SKILL.md"), "utf8");
  assert.match(completeSkill, /evidence\.json/);
  assert.match(completeSkill, /npx nexus-devflow evidence reuse/);
  assert.match(completeSkill, /Never use automated checks to substitute for the independent reviewer gate/);

  const workflow = fs.readFileSync(path.join(repoRoot, "devflow", "workflow.md"), "utf8");
  assert.doesNotMatch(workflow, /\/devflow-doctor|\/devflow-status|\/continuous\b/);
});

test("extras/skills/browseros-neo satisfies skill budgets and E2E test-plan/evidence contracts", () => {
  const budgetResult = checkSkillBudgets(extrasSkillsRoot);
  assert.deepEqual(
    budgetResult.violations,
    [],
    `extras/skills budget violations: ${budgetResult.violations.join("; ")}`
  );

  const skillPath = path.join(extrasSkillsRoot, "browseros-neo", "SKILL.md");
  const templatePath = path.join(extrasSkillsRoot, "browseros-neo", "reference", "e2e-templates.md");
  assert.equal(fs.existsSync(skillPath), true, "extras/skills/browseros-neo/SKILL.md must exist");
  assert.equal(fs.existsSync(templatePath), true, "extras/skills/browseros-neo/reference/e2e-templates.md must exist");

  const skill = fs.readFileSync(skillPath, "utf8");
  assert.match(skill, /name_session/);
  assert.match(skill, /devflow\/reports\/\{run-id\}\/browser-test-plan\.md/);
  assert.match(skill, /devflow\/reports\/\{run-id\}\/evidence\.md/);
  assert.match(skill, /E2E Test/i);
  assert.match(skill, /E2E Debug/i);
  assert.doesNotMatch(skill, /recordVideo/);
});

test("131a autonomous feature-branch policies are present across feature, implement, audit, and complete", () => {
  const feature = fs.readFileSync(path.join(agentsSkillsRoot, "feature", "SKILL.md"), "utf8");
  assert.match(feature, /execution\.autoApproveSpec/);

  const implement = fs.readFileSync(path.join(agentsSkillsRoot, "implement", "SKILL.md"), "utf8");
  assert.match(implement, /execution\.autoCommitFeatureBranch/);
  assert.match(implement, /execution\.tier/);
  assert.doesNotMatch(implement, /execution\.engine/);
  assert.match(implement, /option-a-evidence-packet/);

  const reviewRef = fs.readFileSync(
    path.join(agentsSkillsRoot, "audit", "reference", "independent-review.md"),
    "utf8"
  );
  assert.match(reviewRef, /execution\.autoCommitFeatureBranch/);

  const complete = fs.readFileSync(path.join(agentsSkillsRoot, "complete", "SKILL.md"), "utf8");
  assert.match(complete, /delivery\.gate/);
  assert.match(complete, /option-a-evidence-packet/);

  const devflowHelp = fs.readFileSync(path.join(agentsSkillsRoot, "devflow-help", "SKILL.md"), "utf8");
  assert.match(devflowHelp, /execution/);
  assert.match(devflowHelp, /delivery\.gate/);
});

test("131b devflow-mode, devflow-help, bundled playbooks, and adapter contracts", () => {
  for (const name of ["feature.md", "bug-fix.md", "refactor.md", "discovery.md", "autonomous-queue.md", "visual-parity.md", "perf-issue.md"]) {
    const pbPath = path.join(agentsSkillsRoot, "devflow-mode", "playbooks", name);
    assert.equal(fs.existsSync(pbPath), true, `Missing bundled playbook: ${name}`);
  }

  // The router table must offer every bundled playbook, so a new one is reachable.
  const devflowModeSkill = fs.readFileSync(path.join(agentsSkillsRoot, "devflow-mode", "SKILL.md"), "utf8");
  const routeRows = devflowModeSkill.split("\n").filter((line) => /^\|\s*[^|]+\|\s*`playbooks\/[a-z-]+\.md`/.test(line));
  assert.equal(routeRows.length, 8, `Expected 8 playbook rows in the Step 2 table, found ${routeRows.length}`);
  for (const name of ["visual-parity.md", "perf-issue.md", "pause-safely.md"]) {
    assert.match(devflowModeSkill, new RegExp(`\\\`playbooks/${name.replace(".", "\\.")}\\\``), `Step 2 table is missing ${name}`);
  }

  // Visual/perf playbooks must carry their blocking prerequisites and banned phrasings.
  const banned = /driver skill|benchmark-checklist|sequence-verifiable-units|architect|Opening a PR|\/deslop|gh pr|babysit/i;
  for (const name of ["visual-parity.md", "perf-issue.md"]) {
    const body = fs.readFileSync(path.join(agentsSkillsRoot, "devflow-mode", "playbooks", name), "utf8");
    assert.doesNotMatch(body, banned, `${name} still contains a banned phrase`);
  }
  const visual = fs.readFileSync(path.join(agentsSkillsRoot, "devflow-mode", "playbooks", "visual-parity.md"), "utf8");
  assert.match(visual, /npm run test:browser/);
  assert.match(visual, /playwright\.config\.ts/);
  assert.match(visual, /blocking prerequisite/i);
  assert.match(visual, /devflow\/reports\/\{run-id\}\/visual-parity\//);
  const perf = fs.readFileSync(path.join(agentsSkillsRoot, "devflow-mode", "playbooks", "perf-issue.md"), "utf8");
  assert.match(perf, /devflow\/reports\/\{run-id\}\/perf\//);
  assert.match(perf, /TDD-Red/);
  assert.match(perf, /not possible/i);
  assert.match(perf, /decision\.tsv/);

  // Every bundled playbook carries exactly one Reply contract and one Exit predicate.
  const bundled = fs.readdirSync(path.join(agentsSkillsRoot, "devflow-mode", "playbooks")).filter((f) => f.endsWith(".md"));
  assert.equal(bundled.length, 8, `Expected 8 bundled playbooks, found ${bundled.length}`);
  for (const name of bundled) {
    const body = fs.readFileSync(path.join(agentsSkillsRoot, "devflow-mode", "playbooks", name), "utf8");
    const replies = (body.match(/^\*\*Reply:\*\*/gm) ?? []).length;
    const exits = (body.match(/^\*\*Exit predicate:\*\*/gm) ?? []).length;
    assert.equal(replies, 1, `${name} must carry exactly one **Reply:** contract (found ${replies})`);
    assert.equal(exits, 1, `${name} must carry exactly one **Exit predicate:** (found ${exits})`);
    assert.ok(Buffer.byteLength(body, "utf8") <= 32 * 1024, `${name} exceeds the 32KB playbook ceiling`);
  }

  // pause-safely writes its resume note into AI_HANDOFF.md only, never a new store.
  const pause = fs.readFileSync(path.join(agentsSkillsRoot, "devflow-mode", "playbooks", "pause-safely.md"), "utf8");
  assert.match(pause, /AI_HANDOFF\.md/);
  assert.match(pause, /§1 Current State/);
  assert.match(pause, /§2 Active Lock/);
  assert.match(pause, /stage\.md/);
  assert.match(pause, /Never create a new schema/i);
  assert.match(pause, /wip:/);

  const bugFix = fs.readFileSync(path.join(agentsSkillsRoot, "devflow-mode", "playbooks", "bug-fix.md"), "utf8");
  assert.match(bugFix, /decision\.tsv/);

  const adaptersRef = fs.readFileSync(
    path.join(agentsSkillsRoot, "devflow-mode", "reference", "platform-adapters.md"),
    "utf8"
  );
  for (const runtime of ["Antigravity", "Claude Code", "Codex", "Copilot", "OpenCode"]) {
    assert.match(adaptersRef, new RegExp(runtime, "i"));
  }

  const devflowHelp = fs.readFileSync(path.join(agentsSkillsRoot, "devflow-help", "SKILL.md"), "utf8");
  assert.match(devflowHelp, /Interactive Guide & Prompt Builder/i);
  assert.match(devflowHelp, /Legacy Command Routing/i);
  assert.equal(
    fs.existsSync(path.join(agentsSkillsRoot, "devflow-help", "scripts", "run-state.mjs")),
    true
  );

  const budgetResult = checkSkillBudgets(agentsSkillsRoot);
  assert.deepEqual(budgetResult.violations, [], `Budget violations: ${budgetResult.violations.join("; ")}`);
});

test("131c evidence-first verification, onboard verify bootstrap, and audit prove-by-run contracts", () => {
  const verifySkill = fs.readFileSync(path.join(agentsSkillsRoot, "verify", "SKILL.md"), "utf8");
  for (const heading of ["## Launch", "## Doctor", "## Drive", "## Evidence", "## Cleanup"]) {
    assert.match(verifySkill, new RegExp(`^${heading}$`, "m"));
  }
  assert.doesNotMatch(verifySkill, /d:\\devtools/i);

  const verifyStatusDoc = fs.readFileSync(
    path.join(agentsSkillsRoot, "verify", "features", "status-and-doctor.md"),
    "utf8"
  );
  assert.match(verifyStatusDoc, /execution\.tier/);
  assert.match(verifyStatusDoc, /verification_driver_skill/);

  const onboardSkill = fs.readFileSync(path.join(agentsSkillsRoot, "onboard", "SKILL.md"), "utf8");
  assert.match(onboardSkill, /\.agents\/skills\/verify\/SKILL\.md/);

  const brownfield = fs.readFileSync(
    path.join(agentsSkillsRoot, "onboard", "reference", "brownfield.md"),
    "utf8"
  );
  assert.match(brownfield, /\.agents\/skills\/verify\/SKILL\.md/);

  const checkRef = fs.readFileSync(
    path.join(agentsSkillsRoot, "check", "reference", "verify.md"),
    "utf8"
  );
  assert.match(checkRef, /\.agents\/skills\/verify\/SKILL\.md/);
  assert.match(checkRef, /verify-layers\.json/);
  assert.match(checkRef, /devflow\/reports\/\{xxx-slug\}\//);

  const auditSkill = fs.readFileSync(path.join(agentsSkillsRoot, "audit", "SKILL.md"), "utf8");
  assert.doesNotMatch(auditSkill, /\/autopilot\b/);
  assert.match(auditSkill, /Prove-by-Run/);
  assert.match(auditSkill, /\bunverified\b/);
});

test("132 native verify adapter sync and playbook path contracts across onboard, devflow-mode, and devflow-help", () => {
  const devflowMode = fs.readFileSync(path.join(agentsSkillsRoot, "devflow-mode", "SKILL.md"), "utf8");
  assert.match(devflowMode, /devflow\/playbooks/);

  const doctorRef = fs.readFileSync(
    path.join(agentsSkillsRoot, "devflow-help", "reference", "doctor.md"),
    "utf8"
  );
  assert.match(doctorRef, /devflow\/playbooks/);

  for (const rel of ["onboard/SKILL.md", "onboard/reference/brownfield.md"]) {
    const text = fs.readFileSync(path.join(agentsSkillsRoot, rel), "utf8");
    for (const h2 of ["## Launch", "## Doctor", "## Drive", "## Evidence", "## Cleanup"]) {
      assert.ok(text.includes(h2), `${rel} missing ${h2}`);
    }
    assert.match(text, /devflow\/reports\/\{run-id\}\//);
    assert.match(text, /\.claude\/skills\/verify\//);
  }
});

test("Option 3 role split separates standalone /feature Spec Workbench from default /devflow-mode routing in devflow-help", () => {
  const feature = fs.readFileSync(path.join(agentsSkillsRoot, "feature", "SKILL.md"), "utf8");
  assert.match(feature, /Spec & Slicing Workbench/i);
  assert.match(feature, /Direct `\/feature` invocation/i);
  assert.match(feature, /Coordinator invocation inside `\/devflow-mode`/i);
  assert.match(feature, /execution\.autoApproveSpec/);

  const devflowHelp = fs.readFileSync(path.join(agentsSkillsRoot, "devflow-help", "SKILL.md"), "utf8");
  assert.match(devflowHelp, /Routing by Task Nature/i);
  // The four Spec Workbench signals now live once, in the shared routing reference.
  assert.match(devflowHelp, /devflow-mode\/reference\/routing\.md/);
  assert.doesNotMatch(devflowHelp, /Oversized \/ Needs Slicing/i);
  assert.doesNotMatch(devflowHelp, /Spec-Ahead \/ Multi-Run Grooming/i);
  assert.doesNotMatch(devflowHelp, /-> `\/devflow-mode` or `\/feature`/);
  assert.doesNotMatch(devflowHelp, /-> `\/devflow-mode` or `\/implement \[id\]`/);

  const routingRef = fs.readFileSync(
    path.join(agentsSkillsRoot, "devflow-mode", "reference", "routing.md"),
    "utf8"
  );
  assert.match(routingRef, /Oversized \/ Needs Slicing/i);
  assert.match(routingRef, /Spec-Ahead \/ Multi-Run Grooming/i);
  assert.match(routingRef, /Taste-Heavy UI\/UX/i);
  assert.match(routingRef, /Guided \/ Micro-Slice \/ Pairing/i);
});
