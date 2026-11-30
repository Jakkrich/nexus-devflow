import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { validateUltraCleanPurge } from "../validate-framework.js";

const repoRoot = path.resolve(import.meta.dirname, "../..");

async function createCleanFixtureRoot(): Promise<string> {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "ultra-clean-purge-"));
  await fs.mkdir(path.join(root, "extras", "skills", "browseros-neo"), { recursive: true });
  await fs.mkdir(path.join(root, ".agents", "skills", "feature"), { recursive: true });
  await fs.mkdir(path.join(root, ".claude", "skills", "feature"), { recursive: true });
  await fs.mkdir(path.join(root, "evals", "routing"), { recursive: true });
  await fs.mkdir(path.join(root, "docs", "commands", "browseros-neo"), { recursive: true });
  await fs.mkdir(path.join(root, "packages", "create-nexus-devflow", "lib"), { recursive: true });
  await fs.writeFile(
    path.join(root, "packages", "create-nexus-devflow", "lib", "skill-registry-engine.ts"),
    "export const BUNDLED_EXTRAS_SKILLS = ['browseros-neo'];\n",
    "utf8"
  );
  await fs.writeFile(path.join(root, "README.md"), "# Nexus-DevFlow\n", "utf8");
  return root;
}

describe("Ultra-Clean Purge Automated Validation", () => {
  it("passes cleanly on the current repository", () => {
    const failures = validateUltraCleanPurge(repoRoot, [], { silent: true });
    assert.deepEqual(failures, []);
  });

  it("fails when removed extras, visual skills, vendor installer code, or orphan docs return", async () => {
    const fixture = await createCleanFixtureRoot();
    try {
      await fs.mkdir(path.join(fixture, "extras", "skills", "vendor"), { recursive: true });
      await fs.mkdir(path.join(fixture, ".agents", "skills", "archify"), { recursive: true });
      await fs.writeFile(path.join(fixture, "evals", "routing", "diagram-design.json"), "{}", "utf8");
      await fs.mkdir(path.join(fixture, "docs", "commands", "vendor"), { recursive: true });
      await fs.writeFile(
        path.join(fixture, "packages", "create-nexus-devflow", "lib", "legacy.ts"),
        "export function installThirdPartySkill() {}\n",
        "utf8"
      );
      await fs.writeFile(path.join(fixture, "README.md"), "Install archify and setup-tests\n", "utf8");

      const failures = validateUltraCleanPurge(fixture, [], { silent: true });
      assert.equal(failures.length >= 6, true, `Expected >= 6 violations, got: ${failures.join("; ")}`);
      assert.ok(failures.some((m) => m.includes("extras/skills")));
      assert.ok(failures.some((m) => m.includes(".agents\\skills\\archify") || m.includes(".agents/skills/archify")));
      assert.ok(failures.some((m) => m.includes("diagram-design.json")));
      assert.ok(failures.some((m) => m.includes("docs/commands/vendor")));
      assert.ok(failures.some((m) => m.includes("installThirdPartySkill")));
      assert.ok(failures.some((m) => m.includes("archify")));
    } finally {
      await fs.rm(fixture, { recursive: true, force: true });
    }
  });
});
