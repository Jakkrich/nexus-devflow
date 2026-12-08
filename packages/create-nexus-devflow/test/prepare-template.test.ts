import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { loadCoreSkillInventory } from "../lib/core-skill-inventory.js";
import {
  buildTrackedIndex,
  copyFilteredTree,
  loadTrackedRepoIndex,
  shouldCopyExtrasEntry,
  shouldCopyTemplateEntry
} from "../scripts/prepare-template.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const packageRoot = path.resolve(__dirname, "..");
const repoRoot = path.resolve(packageRoot, "..", "..");
const templateRoot = path.join(packageRoot, "template");

test("root .gitignore covers transient, raw inbox, analysis, and development files", async () => {
  const gitignoreContent = await fs.readFile(path.join(repoRoot, ".gitignore"), "utf8");

  // Must ignore raw inbox files to protect client secrets / sensitive documents
  assert.match(gitignoreContent, /devflow\/inbox\/\*\/raw\/\*/);
  assert.match(gitignoreContent, /devflow\/inbox\/raw\/\*/);

  // Must ignore analysis artifacts
  assert.match(gitignoreContent, /devflow\/analysis\/\*/);

  // Must ignore scratch files
  assert.match(gitignoreContent, /devflow\/scratch\/\*/);

  // Must ignore state
  assert.match(gitignoreContent, /devflow\/\.state\//);
  assert.match(gitignoreContent, /\.nexus\//);
});

test("template packaging strictly excludes devflow development and transient folders", async () => {
  // Check if template exists (or run check after build)
  try {
    const templateDevflow = path.join(templateRoot, "devflow");
    const stat = await fs.stat(templateDevflow);
    if (!stat.isDirectory()) return;

    // Must NOT contain devflow/inbox
    await assert.rejects(
      async () => await fs.stat(path.join(templateDevflow, "inbox")),
      { code: "ENOENT" },
      "template should not contain devflow/inbox"
    );

    // Must NOT contain devflow/analysis
    await assert.rejects(
      async () => await fs.stat(path.join(templateDevflow, "analysis")),
      { code: "ENOENT" },
      "template should not contain devflow/analysis"
    );

    // Must NOT contain devflow/scratch
    await assert.rejects(
      async () => await fs.stat(path.join(templateDevflow, "scratch")),
      { code: "ENOENT" },
      "template should not contain devflow/scratch"
    );

    // Must NOT contain DevFlow's own formal specs, guard config, or formal verification skills
    await assert.rejects(
      async () => await fs.stat(path.join(templateRoot, "formal")),
      { code: "ENOENT" },
      "template should not contain formal/"
    );
    await assert.rejects(
      async () => await fs.stat(path.join(templateDevflow, "check-layers.json")),
      { code: "ENOENT" },
      "template should not contain devflow/check-layers.json"
    );
    await assert.rejects(
      async () => await fs.stat(path.join(templateRoot, ".agents", "skills", "run-isolation-formal")),
      { code: "ENOENT" },
      "template should not bundle local run-isolation-formal skill"
    );

    // Must NOT contain devflow/research
    await assert.rejects(
      async () => await fs.stat(path.join(templateDevflow, "research")),
      { code: "ENOENT" },
      "template should not contain devflow/research"
    );

    // Must NOT contain devflow/reports content. The folder itself ships, but
    // only its ignore rules: a fresh project needs them so `git add -A` cannot
    // sweep run noise (`build.log`, traces) into the first commit. No report,
    // evidence packet, or proof artifact from this repo may travel.
    const templateReports = path.join(templateDevflow, "reports");
    const shippedReports = (await fs.readdir(templateReports)).sort();
    assert.deepEqual(
      shippedReports,
      [".gitignore", ".gitkeep"],
      "template reports must contain only the ignore rules"
    );

    // Must NOT contain prototypes
    await assert.rejects(
      async () => await fs.stat(path.join(templateRoot, "prototypes")),
      { code: "ENOENT" },
      "template should not contain prototypes"
    );
  } catch (err: unknown) {
    if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err;
  }
});

test("shouldCopyTemplateEntry excludes untracked files when tracked index is provided", async () => {
  const inventory = await loadCoreSkillInventory(path.join(repoRoot, "agent-bundle.manifest.json"));
  const tracked = buildTrackedIndex([
    "AGENTS.md",
    ".agents/skills/feature/SKILL.md",
    "devflow/reference/running-id-contract.md"
  ]);

  assert.equal(
    shouldCopyTemplateEntry(".agents/skills/feature/SKILL.md", false, inventory, tracked),
    true
  );
  assert.equal(
    shouldCopyTemplateEntry(".agents/skills/feature", true, inventory, tracked),
    true
  );
  assert.equal(
    shouldCopyTemplateEntry(".agents/skills/feature/scratch-untracked.md", false, inventory, tracked),
    false
  );
  assert.equal(
    shouldCopyTemplateEntry(".agents/skills/feature/untracked-dir", true, inventory, tracked),
    false
  );
  assert.equal(
    shouldCopyTemplateEntry("devflow/reference/untracked-draft.md", false, inventory, tracked),
    false
  );
  assert.equal(
    shouldCopyTemplateEntry("devflow/reference/running-id-contract.md", false, inventory, tracked),
    true
  );
  assert.equal(
    shouldCopyTemplateEntry(".agents/skills/feature/scratch-untracked.md", false, inventory, null),
    true
  );
});

test("shouldCopyTemplateEntry excludes DevFlow formal specs, guard config, and local formal skills even when tracked", async () => {
  const inventory = await loadCoreSkillInventory(path.join(repoRoot, "agent-bundle.manifest.json"));
  const tracked = buildTrackedIndex([
    "AGENTS.md",
    "devflow/check-layers.json",
    "formal/RunStateAllocation.tla",
    "formal/check-layers.json",
    ".agents/skills/run-isolation-formal/SKILL.md",
    ".claude/skills/run-isolation-formal/SKILL.md"
  ]);

  assert.equal(shouldCopyTemplateEntry("AGENTS.md", false, inventory, tracked), true);
  assert.equal(shouldCopyTemplateEntry("devflow/check-layers.json", false, inventory, tracked), false);
  assert.equal(shouldCopyTemplateEntry("formal/RunStateAllocation.tla", false, inventory, tracked), false);
  assert.equal(shouldCopyTemplateEntry("formal/check-layers.json", false, inventory, tracked), false);
  assert.equal(
    shouldCopyTemplateEntry(".agents/skills/run-isolation-formal/SKILL.md", false, inventory, tracked),
    false
  );
  assert.equal(
    shouldCopyTemplateEntry(".claude/skills/run-isolation-formal/SKILL.md", false, inventory, tracked),
    false
  );
});

test("loadTrackedRepoIndex tracks only committed/staged files inside a real git repo and returns null outside git", async () => {
  const nonGitDir = await fs.mkdtemp(path.join(os.tmpdir(), "devflow-nongit-"));
  const gitDir = await fs.mkdtemp(path.join(os.tmpdir(), "devflow-git-"));
  try {
    assert.equal(loadTrackedRepoIndex(nonGitDir), null);

    execFileSync("git", ["init"], { cwd: gitDir, stdio: "ignore" });
    await fs.mkdir(path.join(gitDir, ".agents", "skills", "feature"), { recursive: true });
    await fs.writeFile(path.join(gitDir, ".agents", "skills", "feature", "SKILL.md"), "# feature\n");
    await fs.writeFile(path.join(gitDir, ".agents", "skills", "feature", "untracked.md"), "scratch\n");
    execFileSync("git", ["add", ".agents/skills/feature/SKILL.md"], { cwd: gitDir, stdio: "ignore" });

    const tracked = loadTrackedRepoIndex(gitDir);
    assert.ok(tracked, "expected tracked index for real git repo");
    assert.equal(tracked.files.has(".agents/skills/feature/SKILL.md"), true);
    assert.equal(tracked.files.has(".agents/skills/feature/untracked.md"), false);

    // Corrupt .git/index to simulate git ls-files failure inside a real git repo -> must throw, not silently return null
    await fs.writeFile(path.join(gitDir, ".git", "index"), "corrupt-index-bytes");
    assert.throws(() => loadTrackedRepoIndex(gitDir), /Failed to list tracked files/);
  } finally {
    await fs.rm(nonGitDir, { recursive: true, force: true });
    await fs.rm(gitDir, { recursive: true, force: true });
  }
});

test("shouldCopyExtrasEntry bundles only tracked extras/skills files and package.json declares extras/", async () => {
  const mod = await import("../scripts/prepare-template.js");
  assert.equal(typeof (mod as Record<string, unknown>).shouldCopyExtrasEntry, "function");
  const shouldCopyExtrasEntry = (mod as {
    shouldCopyExtrasEntry: (normalized: string, isDir: boolean, tracked: ReturnType<typeof buildTrackedIndex> | null) => boolean;
  }).shouldCopyExtrasEntry;

  const tracked = buildTrackedIndex([
    "extras/skills/browseros-neo/SKILL.md",
    "extras/skills/browseros-neo/reference/e2e-templates.md"
  ]);

  assert.equal(shouldCopyExtrasEntry("extras/skills/browseros-neo/SKILL.md", false, tracked), true);
  assert.equal(shouldCopyExtrasEntry("extras/skills/browseros-neo", true, tracked), true);
  assert.equal(shouldCopyExtrasEntry("extras/skills/browseros-neo/untracked.md", false, tracked), false);

  const pkgJson = JSON.parse(await fs.readFile(path.join(packageRoot, "package.json"), "utf8")) as { files?: string[] };
  assert.ok(Array.isArray(pkgJson.files) && pkgJson.files.includes("extras/"), "package.json files must include extras/");

  const gitignore = await fs.readFile(path.join(repoRoot, ".gitignore"), "utf8");
  assert.match(gitignore, /packages\/create-nexus-devflow\/extras\//);
});

test("sanitizeStarterFiles replaces maintainer plans with clean reference starter templates", async () => {
  const mod = await import("../scripts/prepare-template.js");
  assert.equal(typeof (mod as Record<string, unknown>).sanitizeStarterFiles, "function");
  const sanitizeStarterFiles = (mod as {
    sanitizeStarterFiles: (targetTemplateRoot?: string, sourceRepoRoot?: string) => Promise<void>;
  }).sanitizeStarterFiles;

  const tempTemplate = await fs.mkdtemp(path.join(os.tmpdir(), "devflow-starter-plans-"));
  try {
    await fs.mkdir(path.join(tempTemplate, "devflow", "context"), { recursive: true });
    await fs.mkdir(path.join(tempTemplate, "devflow", "history"), { recursive: true });
    await fs.writeFile(
      path.join(tempTemplate, "AGENTS.md"),
      "# Project\n\n## Verification & Commands\n- internal\n",
      "utf8"
    );
    await fs.writeFile(
      path.join(tempTemplate, "devflow", "project-plan.md"),
      await fs.readFile(path.join(repoRoot, "devflow", "project-plan.md"), "utf8"),
      "utf8"
    );
    await fs.writeFile(
      path.join(tempTemplate, "devflow", "build-plan.md"),
      await fs.readFile(path.join(repoRoot, "devflow", "build-plan.md"), "utf8"),
      "utf8"
    );
    await fs.writeFile(
      path.join(tempTemplate, "AI_HANDOFF.md"),
      await fs.readFile(path.join(repoRoot, "AI_HANDOFF.md"), "utf8"),
      "utf8"
    );

    await sanitizeStarterFiles(tempTemplate, repoRoot);

    const refProjectPlan = await fs.readFile(
      path.join(repoRoot, "devflow", "reference", "project-plan-template.md"),
      "utf8"
    );
    const refBuildPlan = await fs.readFile(
      path.join(repoRoot, "devflow", "reference", "build-plan-template.md"),
      "utf8"
    );
    const refAiHandoff = await fs.readFile(
      path.join(repoRoot, "devflow", "reference", "ai-handoff-template.md"),
      "utf8"
    );
    const outProjectPlan = await fs.readFile(path.join(tempTemplate, "devflow", "project-plan.md"), "utf8");
    const outBuildPlan = await fs.readFile(path.join(tempTemplate, "devflow", "build-plan.md"), "utf8");
    const outAiHandoff = await fs.readFile(path.join(tempTemplate, "AI_HANDOFF.md"), "utf8");

    assert.equal(outProjectPlan, refProjectPlan);
    assert.equal(outBuildPlan, refBuildPlan);
    assert.equal(outAiHandoff, refAiHandoff);
    assert.ok(!outBuildPlan.includes("131a"));
    assert.ok(!outBuildPlan.includes("DISC-2026"));
    assert.ok(!/nexus-devflow|pokeduel|poteto-starter/i.test(outAiHandoff));
    const outAgents = await fs.readFile(path.join(tempTemplate, "AGENTS.md"), "utf8");
    assert.ok(outAgents.includes("<!-- devflow:onboarding-required -->"));

    // F-04 regression: fail loudly if reference starter templates are missing
    const emptySourceRoot = await fs.mkdtemp(path.join(os.tmpdir(), "devflow-missing-ref-"));
    try {
      await assert.rejects(() => sanitizeStarterFiles(tempTemplate, emptySourceRoot), { code: "ENOENT" });
    } finally {
      await fs.rm(emptySourceRoot, { recursive: true, force: true });
    }
  } finally {
    await fs.rm(tempTemplate, { recursive: true, force: true });
  }
});

test("copyFilteredTree copies tracked files and excludes untracked files even with Windows extended paths", async () => {
  const inventory = await loadCoreSkillInventory(path.join(repoRoot, "agent-bundle.manifest.json"));
  const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), "devflow-copy-tree-"));
  const srcRoot = path.join(tempRoot, "repo");
  const destRoot = path.join(tempRoot, "out");

  try {
    await fs.mkdir(path.join(srcRoot, ".agents", "skills", "feature"), { recursive: true });
    await fs.mkdir(path.join(srcRoot, "extras", "skills", "browseros-neo"), { recursive: true });
    await fs.writeFile(path.join(srcRoot, "AGENTS.md"), "# Agents\n", "utf8");
    await fs.writeFile(path.join(srcRoot, ".agents", "skills", "feature", "SKILL.md"), "# Feature\n", "utf8");
    await fs.writeFile(path.join(srcRoot, ".agents", "skills", "feature", "scratch.md"), "# Scratch\n", "utf8");
    await fs.writeFile(path.join(srcRoot, "extras", "skills", "browseros-neo", "SKILL.md"), "# BrowserOS\n", "utf8");
    await fs.writeFile(path.join(srcRoot, "extras", "skills", "browseros-neo", "draft.md"), "# Draft\n", "utf8");

    const tracked = buildTrackedIndex([
      "AGENTS.md",
      ".agents/skills/feature/SKILL.md",
      "extras/skills/browseros-neo/SKILL.md"
    ]);

    const sourceAgents =
      process.platform === "win32" ? `\\\\?\\${path.join(srcRoot, "AGENTS.md")}` : path.join(srcRoot, "AGENTS.md");
    const sourceDotAgents =
      process.platform === "win32" ? `\\\\?\\${path.join(srcRoot, ".agents")}` : path.join(srcRoot, ".agents");

    await copyFilteredTree(sourceAgents, path.join(destRoot, "template", "AGENTS.md"), "AGENTS.md", (n, d) =>
      shouldCopyTemplateEntry(n, d, inventory, tracked)
    );
    await copyFilteredTree(sourceDotAgents, path.join(destRoot, "template", ".agents"), ".agents", (n, d) =>
      shouldCopyTemplateEntry(n, d, inventory, tracked)
    );
    await copyFilteredTree(
      path.join(srcRoot, "extras", "skills"),
      path.join(destRoot, "extras", "skills"),
      "extras/skills",
      (n, d) => shouldCopyExtrasEntry(n, d, tracked)
    );
    await copyFilteredTree(path.join(srcRoot, "MISSING.md"), path.join(destRoot, "template", "MISSING.md"), "MISSING.md", () => true);

    assert.equal(await fs.readFile(path.join(destRoot, "template", "AGENTS.md"), "utf8"), "# Agents\n");
    assert.equal(
      await fs.readFile(path.join(destRoot, "template", ".agents", "skills", "feature", "SKILL.md"), "utf8"),
      "# Feature\n"
    );
    assert.equal(
      await fs.readFile(path.join(destRoot, "extras", "skills", "browseros-neo", "SKILL.md"), "utf8"),
      "# BrowserOS\n"
    );
    await assert.rejects(() => fs.stat(path.join(destRoot, "template", ".agents", "skills", "feature", "scratch.md")), {
      code: "ENOENT"
    });
    await assert.rejects(() => fs.stat(path.join(destRoot, "extras", "skills", "browseros-neo", "draft.md")), {
      code: "ENOENT"
    });
  } finally {
    await fs.rm(tempRoot, { recursive: true, force: true });
  }
});

