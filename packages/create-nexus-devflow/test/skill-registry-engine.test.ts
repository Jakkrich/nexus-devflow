import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import fsSync from "node:fs";
import path from "node:path";
import os from "node:os";
import { SkillRegistryEngine } from "../lib/skill-registry-engine.js";

describe("SkillRegistryEngine Seam & Lifecycle", () => {
  it("initializes and lists skills from a valid project root", async () => {
    const projectRoot = fsSync.existsSync(path.join(process.cwd(), "agent-bundle.manifest.json"))
      ? process.cwd()
      : path.resolve(process.cwd(), "../..");

    const engine = new SkillRegistryEngine(projectRoot);
    const list = await engine.list();
    assert.ok(list.totalCount > 0);
    assert.ok(list.coreSkills.length > 0);
    assert.ok(list.coreSkills.some((s) => s.name === "feature"));
  });

  it("installs and removes bundled browseros-neo and rejects git URLs", async () => {
    const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "devflow-engine-test-"));
    const repoExtrasRoot = path.resolve(import.meta.dirname, "..", "..", "..", "extras");
    try {
      await fs.mkdir(path.join(tempDir, ".agents", "skills"), { recursive: true });
      await fs.mkdir(path.join(tempDir, ".claude", "skills"), { recursive: true });

      const engine = new SkillRegistryEngine(tempDir);
      await assert.rejects(
        () => engine.install("https://github.com/example/fake-skill", { extrasRoot: repoExtrasRoot }),
        /External Git URL skill installation has been removed/
      );

      const res = await engine.install("browseros-neo", { extrasRoot: repoExtrasRoot });
      assert.deepEqual(res.installedSkills, ["browseros-neo"]);
      assert.equal(res.failedSkills.length, 0);

      const installedList = await engine.list();
      assert.ok(installedList.extraSkills.some((s) => s.name === "browseros-neo"));

      const agentSkillMd = await fs.readFile(
        path.join(tempDir, ".agents", "skills", "browseros-neo", "SKILL.md"),
        "utf8"
      );
      assert.ok(agentSkillMd.includes("browseros-neo"));

      const removeRes = await engine.remove("browseros-neo");
      assert.equal(removeRes.removed, true);

      const afterRemove = await engine.list();
      assert.ok(!afterRemove.extraSkills.some((s) => s.name === "browseros-neo"));
    } finally {
      await fs.rm(tempDir, { recursive: true, force: true });
    }
  });

  it("syncs skills across adapters", async () => {
    const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "devflow-sync-test-"));
    try {
      const agentsSkillDir = path.join(tempDir, ".agents", "skills", "my-custom-skill");
      await fs.mkdir(agentsSkillDir, { recursive: true });
      await fs.writeFile(
        path.join(agentsSkillDir, "SKILL.md"),
        "---\nname: my-custom-skill\ndescription: Custom skill\n---\n# My Custom Skill\n",
        "utf8"
      );
      await fs.mkdir(path.join(tempDir, ".claude", "skills"), { recursive: true });

      const engine = new SkillRegistryEngine(tempDir);
      const syncRes = await engine.sync();
      assert.ok(syncRes.syncedCount >= 1);

      const claudeSkill = await fs.readFile(
        path.join(tempDir, ".claude", "skills", "my-custom-skill", "SKILL.md"),
        "utf8"
      );
      assert.ok(claudeSkill.includes("Custom skill"));
    } finally {
      await fs.rm(tempDir, { recursive: true, force: true });
    }
  });

  it("AC-1: classifies Core Skills and single-adapter sync accurately without agent-bundle.manifest.json", async () => {
    const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "devflow-single-adapter-core-"));
    try {
      await fs.mkdir(path.join(tempDir, "devflow", "context"), { recursive: true });
      await fs.mkdir(path.join(tempDir, "devflow", "history", "features"), { recursive: true });
      await fs.mkdir(path.join(tempDir, "devflow", "history", "fixes"), { recursive: true });
      await fs.mkdir(path.join(tempDir, "devflow", "history", "rollbacks"), { recursive: true });
      await fs.mkdir(path.join(tempDir, "devflow", "reference"), { recursive: true });
      await fs.mkdir(path.join(tempDir, "devflow", "discoveries"), { recursive: true });
      for (const rel of [
        "AI_HANDOFF.md",
        "devflow/context/project-overview.md",
        "devflow/context/coding-standards.md",
        "devflow/context/ai-interaction.md",
        "devflow/context/glossary.md",
        "devflow/project-plan.md",
        "devflow/build-plan.md",
        "devflow/ideas.md",
        "devflow/history/HISTORY.md"
      ]) {
        await fs.writeFile(path.join(tempDir, rel), "# stub\n", "utf8");
      }
      await fs.writeFile(
        path.join(tempDir, "AGENTS.md"),
        "# Test\n\n## Proportional engineering\n\nBuild for established requirements, not hypothetical scale.\n",
        "utf8"
      );
      await fs.mkdir(path.join(tempDir, ".nexus"), { recursive: true });
      await fs.writeFile(
        path.join(tempDir, ".nexus", "nexus-devflow.json"),
        JSON.stringify({ schemaVersion: 1, version: "3.1.0", adapters: ["codex"] }, null, 2),
        "utf8"
      );

      for (const skill of ["feature", "devflow-mode", "devflow-help"]) {
        const skillDir = path.join(tempDir, ".agents", "skills", skill);
        await fs.mkdir(skillDir, { recursive: true });
        await fs.writeFile(
          path.join(skillDir, "SKILL.md"),
          `---\nname: ${skill}\ndescription: ${skill}\n---\n# ${skill}\n`,
          "utf8"
        );
      }

      const engine = new SkillRegistryEngine(tempDir);
      const listing = await engine.list();
      assert.equal(listing.coreSkills.length, 3);
      assert.equal(listing.extraSkills.length, 0);
      assert.ok(listing.coreSkills.every((s) => s.synced === true));

      await assert.rejects(() => engine.remove("feature"), /Cannot remove Core Skill/);

      const { runDoctor } = await import("../lib/doctor.js");
      const doc = await runDoctor(tempDir);
      assert.equal(doc.failCount, 0);
      assert.equal(doc.warnCount, 0);
    } finally {
      await fs.rm(tempDir, { recursive: true, force: true });
    }
  });

  it("AC-1: treats extra/local-extension skills as synced on single-.claude install and flags desync only when both roots exist", async () => {
    const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "devflow-claude-only-sync-"));
    try {
      await fs.mkdir(path.join(tempDir, "devflow"), { recursive: true });
      await fs.writeFile(path.join(tempDir, "AGENTS.md"), "# Test\n", "utf8");
      await fs.mkdir(path.join(tempDir, ".nexus"), { recursive: true });
      await fs.writeFile(
        path.join(tempDir, ".nexus", "nexus-devflow.json"),
        JSON.stringify({
          schemaVersion: 1,
          version: "3.1.0",
          adapters: ["claude"]
        }, null, 2),
        "utf8"
      );
      const claudeSkillDir = path.join(tempDir, ".claude", "skills", "browseros-neo");
      await fs.mkdir(claudeSkillDir, { recursive: true });
      await fs.writeFile(
        path.join(claudeSkillDir, "SKILL.md"),
        "---\nname: browseros-neo\ndescription: sample\n---\n# sample\n",
        "utf8"
      );

      const engine = new SkillRegistryEngine(tempDir);
      const singleListing = await engine.list();
      const singleExt = singleListing.extraSkills.find((s) => s.name === "browseros-neo");
      assert.ok(singleExt);
      assert.equal(singleExt.synced, true);

      const { runDoctor } = await import("../lib/doctor.js");
      const cleanDoc = await runDoctor(tempDir);
      const cleanCheck = cleanDoc.checks.find((c) => c.id === "extra_skills");
      assert.ok(cleanCheck);
      assert.equal(cleanCheck.status, "pass");

      // Now add empty .agents/skills root so both adapters exist -> desync must trigger warn
      await fs.mkdir(path.join(tempDir, ".agents", "skills"), { recursive: true });
      const dualListing = await engine.list();
      const dualExt = dualListing.extraSkills.find((s) => s.name === "browseros-neo");
      assert.ok(dualExt);
      assert.equal(dualExt.synced, false);

      const desyncDoc = await runDoctor(tempDir);
      const desyncCheck = desyncDoc.checks.find((c) => c.id === "extra_skills");
      assert.ok(desyncCheck);
      assert.equal(desyncCheck.status, "warn");
    } finally {
      await fs.rm(tempDir, { recursive: true, force: true });
    }
  });
});
