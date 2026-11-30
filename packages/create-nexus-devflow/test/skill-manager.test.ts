import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import {
  BUNDLED_EXTRAS_SKILLS,
  getExtrasSkillCatalog,
  installExtrasSkill,
  installExtrasSkills,
  listInstalledSkills,
  parseSkillFrontmatter,
  removeExtraSkill,
  syncSkills
} from "../lib/skill-manager.js";

test("parseSkillFrontmatter extracts name, description, and version", () => {
  const content = `---
name: custom-tool
description: A great custom tool for agents
version: 1.2.3
---
# Custom Tool
`;
  const parsed = parseSkillFrontmatter(content);
  assert.equal(parsed.name, "custom-tool");
  assert.equal(parsed.description, "A great custom tool for agents");
  assert.equal(parsed.version, "1.2.3");
});

test("BUNDLED_EXTRAS_SKILLS and getExtrasSkillCatalog expose only browseros-neo", () => {
  const keys = Object.keys(BUNDLED_EXTRAS_SKILLS);
  assert.deepEqual(keys, ["browseros-neo"]);
  assert.equal(BUNDLED_EXTRAS_SKILLS["browseros-neo"].subpath, "extras/skills/browseros-neo");

  const catalog = getExtrasSkillCatalog();
  assert.deepEqual(catalog.map((s) => s.name), ["browseros-neo"]);
});

test("installExtrasSkill, listInstalledSkills, removeExtraSkill, and Core Skill protection lifecycle", async () => {
  const tempProject = await fs.mkdtemp(path.join(os.tmpdir(), "nexus-test-extra-lifecycle-"));
  const repoExtrasRoot = path.resolve(import.meta.dirname, "..", "..", "..", "extras");

  try {
    await fs.mkdir(path.join(tempProject, ".nexus"), { recursive: true });
    await fs.writeFile(
      path.join(tempProject, ".nexus", "nexus-devflow.json"),
      JSON.stringify({ schemaVersion: 1, name: "test", version: "3.1.0", adapters: ["codex", "claude"] }, null, 2),
      "utf8"
    );

    // Reject external Git URLs and removed vendor/extra names
    await assert.rejects(
      () => installExtrasSkill(tempProject, "https://github.com/example/repo.git", { extrasRoot: repoExtrasRoot }),
      /External Git URL skill installation has been removed/
    );
    await assert.rejects(
      () => installExtrasSkill(tempProject, "vendor", { extrasRoot: repoExtrasRoot }),
      /Unknown or removed extra skill/
    );
    await assert.rejects(
      () => installExtrasSkill(tempProject, "archify", { extrasRoot: repoExtrasRoot }),
      /Unknown or removed extra skill/
    );

    // Install bundled browseros-neo
    const installed = await installExtrasSkill(tempProject, "browseros-neo", { extrasRoot: repoExtrasRoot });
    assert.equal(installed.name, "browseros-neo");
    assert.equal(installed.category, "extra");
    assert.equal(installed.synced, true);

    for (const adapter of [".agents", ".claude"]) {
      await assert.doesNotReject(fs.stat(path.join(tempProject, adapter, "skills", "browseros-neo", "SKILL.md")));
      await assert.doesNotReject(
        fs.stat(path.join(tempProject, adapter, "skills", "browseros-neo", "reference", "e2e-templates.md"))
      );
    }

    const listing = await listInstalledSkills(tempProject);
    assert.equal(listing.extraSkills.length, 1);
    assert.equal(listing.extraSkills[0].name, "browseros-neo");
    assert.equal(listing.extraSkills[0].category, "extra");
    assert.equal(listing.extraSkills[0].synced, true);

    // Attempt removing a core skill should throw
    await fs.writeFile(
      path.join(tempProject, "agent-bundle.manifest.json"),
      JSON.stringify({ core_skills: ["discovery", "feature"] }),
      "utf8"
    );
    await assert.rejects(
      () => removeExtraSkill(tempProject, "discovery"),
      /Cannot remove Core Skill/
    );

    // Remove installed extra skill
    const removed = await removeExtraSkill(tempProject, "browseros-neo");
    assert.equal(removed, true);
    const postListing = await listInstalledSkills(tempProject);
    assert.equal(postListing.extraSkills.length, 0);
  } finally {
    await fs.rm(tempProject, { recursive: true, force: true });
  }
});

test("syncSkills duplicates all skills from .agents to .claude", async () => {
  const tempProject = await fs.mkdtemp(path.join(os.tmpdir(), "nexus-test-sync-"));

  try {
    const agentsSkillDir = path.join(tempProject, ".agents", "skills", "tool-a");
    await fs.mkdir(agentsSkillDir, { recursive: true });
    await fs.writeFile(path.join(agentsSkillDir, "SKILL.md"), "# Tool A", "utf8");

    const result = await syncSkills(tempProject);
    assert.equal(result.syncedCount, 1);
    assert.deepEqual(result.skills, ["tool-a"]);

    const claudeSkill = await fs.readFile(
      path.join(tempProject, ".claude", "skills", "tool-a", "SKILL.md"),
      "utf8"
    );
    assert.equal(claudeSkill, "# Tool A");
  } finally {
    await fs.rm(tempProject, { recursive: true, force: true });
  }
});

test("installExtrasSkills installs browseros-neo offline and handles empty selection", async () => {
  const tempProject = await fs.mkdtemp(path.join(os.tmpdir(), "nexus-test-extras-offline-"));
  const repoExtrasRoot = path.resolve(import.meta.dirname, "..", "..", "..", "extras");

  try {
    await fs.mkdir(path.join(tempProject, ".agents", "skills"), { recursive: true });
    await fs.mkdir(path.join(tempProject, ".claude", "skills"), { recursive: true });

    const installed = await installExtrasSkills(tempProject, ["browseros-neo"], {
      force: true,
      extrasRoot: repoExtrasRoot
    });

    assert.deepEqual(installed.map((d) => d.name), ["browseros-neo"]);

    for (const adapter of [".agents", ".claude"]) {
      await assert.doesNotReject(fs.stat(path.join(tempProject, adapter, "skills", "browseros-neo", "SKILL.md")));
      await assert.doesNotReject(
        fs.stat(path.join(tempProject, adapter, "skills", "browseros-neo", "reference", "e2e-templates.md"))
      );
    }

    const emptyInstall = await installExtrasSkills(tempProject, [], { extrasRoot: repoExtrasRoot });
    assert.deepEqual(emptyInstall, []);
  } finally {
    await fs.rm(tempProject, { recursive: true, force: true });
  }
});
