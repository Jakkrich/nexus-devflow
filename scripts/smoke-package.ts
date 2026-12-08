import { execSync } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  inspectAdapterSkillInventory,
  loadCoreSkillInventory
} from "../packages/create-nexus-devflow/lib/core-skill-inventory.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");
const pkgDir = path.join(rootDir, "packages", "create-nexus-devflow");

interface BundleManifest {
  skill_contracts?: Record<string, string[]>;
}

async function validateInstalledSkillContracts(
  installRoot: string,
  contracts: Record<string, string[]>
): Promise<void> {
  for (const [skill, requiredText] of Object.entries(contracts)) {
    const contents = await Promise.all(
      [".agents", ".claude"].map((adapter) =>
        fs.readFile(path.join(installRoot, adapter, "skills", skill, "SKILL.md"), "utf8")
      )
    );
    for (const [index, content] of contents.entries()) {
      for (const text of requiredText) {
        if (!content.includes(text)) {
          const adapter = index === 0 ? ".agents" : ".claude";
          throw new Error(`${adapter}/skills/${skill}/SKILL.md is missing lifecycle contract text: ${text}`);
        }
      }
    }
    if (contents[0] !== contents[1]) {
      throw new Error(`${skill} lifecycle contract differs between installed adapters`);
    }
  }
}

async function assertTemplateExcludesDevOnlyFolders(): Promise<void> {
  // Checked here, not in the unit test, because this is the only place the
  // template is known to be freshly built by prepare-template. The unit test used
  // to read whatever `template/` happened to be on disk; that directory is
  // gitignored and survives an interrupted pack, so the assertion could fail on a
  // stale copy and pass once the pack cycle rewrote it.
  const templateDir = path.join(pkgDir, "template");
  const forbidden = [
    "devflow/inbox",
    "devflow/inbox/raw",
    "devflow/analysis",
    "devflow/scratch",
    "devflow/research",
    "devflow/check-layers.json",
    "formal",
    "prototypes",
    ".agents/skills/run-isolation-formal"
  ];
  const leaked: string[] = [];
  for (const rel of forbidden) {
    try {
      await fs.stat(path.join(templateDir, rel));
      leaked.push(rel);
    } catch (err: unknown) {
      if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err;
    }
  }
  if (leaked.length > 0) {
    throw new Error(
      `freshly built template/ carries ${leaked.join(", ")}; packaging must exclude DevFlow-only and transient folders`
    );
  }

  // `devflow/reports` is the one exception: a fresh project needs that folder and
  // its ignore rules, or `git add -A` sweeps run noise into the first commit. Only
  // the rules may travel; no report, evidence packet, or proof from this repo.
  const reportsDir = path.join(templateDir, "devflow", "reports");
  const shippedReports = (await fs.readdir(reportsDir)).sort();
  const expectedReports = [".gitignore", ".gitkeep"];
  if (shippedReports.length !== expectedReports.length || shippedReports.some((name, i) => name !== expectedReports[i])) {
    throw new Error(
      `freshly built template/devflow/reports must contain only ${expectedReports.join(", ")}, found: ${shippedReports.join(", ") || "(empty)"}`
    );
  }
}

async function smokeTestPackage(): Promise<void> {
  console.log("Running smoke test for create-nexus-devflow package...\n");

  // 1. Build and prepare template
  console.log("1. Building create-nexus-devflow...");
  execSync("npm run build", { cwd: pkgDir, stdio: "inherit" });
  execSync("npm run prepare-template", { cwd: pkgDir, stdio: "inherit" });
  await assertTemplateExcludesDevOnlyFolders();

  // 2. NPM Pack
  console.log("\n2. Packaging create-nexus-devflow...");
  const packOutput = execSync("npm pack", { cwd: pkgDir, encoding: "utf8" });
  const tgzName = packOutput.trim().split(/\r?\n/).pop()!;
  const tgzPath = path.join(pkgDir, tgzName);

  console.log(`Created tarball: ${tgzName}`);

  // Re-ensure template exists for direct bin execution test
  execSync("npm run prepare-template", { cwd: pkgDir, stdio: "inherit" });

  // 3. Test overlay in temp directory
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "devflow-smoke-"));
  console.log(`\n3. Testing overlay in temp directory: ${tempDir}`);

  try {
    const binPath = path.join(pkgDir, "dist", "bin", "create-nexus-devflow.js");
    execSync(`node "${binPath}" "${tempDir}" --yes --role full`, { stdio: "inherit" });

    // Verify key files exist in temp directory
    const expected = [
      "AGENTS.md",
      "CLAUDE.md",
      "AI_HANDOFF.md",
      "LICENSE",
      ".agents/skills",
      ".claude/skills",
      ".nexus/nexus-devflow.json",
      "devflow/context/project-overview.md",
      "devflow/reference/help-playbook-protocol.md",
      "devflow/workflow.md",
      ".agents/skills/audit/reference/independent-review.md",
      ".agents/skills/complete/reference/completion-screen.md",
      ".agents/skills/complete/reference/completion-archive.md",
      ".agents/skills/check/reference/try-it-now.md"
    ];

    for (const rel of expected) {
      await fs.stat(path.join(tempDir, rel));
    }

    const inventory = await loadCoreSkillInventory(
      path.join(rootDir, "agent-bundle.manifest.json")
    );
    const manifest = JSON.parse(
      await fs.readFile(path.join(rootDir, "agent-bundle.manifest.json"), "utf8")
    ) as BundleManifest;
    const installedSkills = await inspectAdapterSkillInventory(tempDir, inventory);
    for (const adapter of [".agents", ".claude"] as const) {
      const state = installedSkills[adapter];
      if (state.missingCore.length > 0 || state.localExtensions.length > 0) {
        throw new Error(
          `${adapter}/skills package inventory mismatch: missing=[${state.missingCore.join(", ")}], local=[${state.localExtensions.join(", ")}]`
        );
      }
    }
    await validateInstalledSkillContracts(tempDir, manifest.skill_contracts || {});

    console.log(`\n[SUCCESS] Package smoke test passed with ${inventory.count} Core Skills per adapter!`);
  } finally {
    await fs.rm(tempDir, { recursive: true, force: true });
    await fs.rm(tgzPath, { force: true });
    execSync("npm run postpack", { cwd: pkgDir, stdio: "inherit" });
  }
}

smokeTestPackage().catch((err: unknown) => {
  console.error("\n[FAILED] Package smoke test failed:", err instanceof Error ? err.message : String(err));
  process.exit(1);
});
