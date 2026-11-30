import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test, { describe, it } from "node:test";
import { checkDocsCompleteness, formatDocsCompletenessReport } from "../check-docs-completeness.js";

const repoRoot = path.resolve(import.meta.dirname, "../..");

async function copyDir(src: string, dest: string): Promise<void> {
  await fs.mkdir(dest, { recursive: true });
  const entries = await fs.readdir(src, { withFileTypes: true });
  for (const entry of entries) {
    const srcPath = path.join(src, entry.name);
    const destPath = path.join(dest, entry.name);
    if (entry.isDirectory()) {
      await copyDir(srcPath, destPath);
    } else if (entry.isFile()) {
      await fs.copyFile(srcPath, destPath);
    }
  }
}

async function createTempRepoFixture(): Promise<string> {
  const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), "docs-completeness-"));
  await fs.copyFile(path.join(repoRoot, "agent-bundle.manifest.json"), path.join(tempRoot, "agent-bundle.manifest.json"));
  await copyDir(path.join(repoRoot, ".agents"), path.join(tempRoot, ".agents"));
  await copyDir(path.join(repoRoot, "extras"), path.join(tempRoot, "extras"));
  await copyDir(path.join(repoRoot, "docs"), path.join(tempRoot, "docs"));
  await fs.mkdir(path.join(tempRoot, "packages", "create-nexus-devflow", "bin"), { recursive: true });
  await fs.mkdir(path.join(tempRoot, "packages", "create-nexus-devflow", "lib"), { recursive: true });
  await fs.copyFile(
    path.join(repoRoot, "packages", "create-nexus-devflow", "bin", "create-nexus-devflow.ts"),
    path.join(tempRoot, "packages", "create-nexus-devflow", "bin", "create-nexus-devflow.ts")
  );
  await fs.copyFile(
    path.join(repoRoot, "packages", "create-nexus-devflow", "lib", "mcp-server-engine.ts"),
    path.join(tempRoot, "packages", "create-nexus-devflow", "lib", "mcp-server-engine.ts")
  );
  return tempRoot;
}

describe("Web Docs Completeness Automation", () => {
  it("reports 100% completeness on the repository with zero broken links or stale references", async () => {
    const report = await checkDocsCompleteness(repoRoot);
    assert.equal(report.ok, true, formatDocsCompletenessReport(report));
    assert.equal(report.summary.coreSkills.covered, report.summary.coreSkills.total);
    assert.equal(report.summary.extrasAndAliases.covered, report.summary.extrasAndAliases.total);
    assert.equal(report.summary.repoLocalSkills.covered, report.summary.repoLocalSkills.total);
    assert.equal(report.summary.cliCommands.covered, report.summary.cliCommands.total);
    assert.equal(report.summary.mcpPrimitives.covered, report.summary.mcpPrimitives.total);
    assert.equal(report.brokenLinks.length, 0);
    assert.equal(report.staleRefs.length, 0);
  });

  it("detects seeded mismatches: missing skill doc, missing CLI doc, broken link, and stale command", async () => {
    const tempRoot = await createTempRepoFixture();
    try {
      // 1. Seed missing Core Skill doc page (remove commands/idea/index.html)
      await fs.rm(path.join(tempRoot, "docs", "commands", "idea"), { recursive: true, force: true });

      // 2. Seed missing CLI command doc (strip verify-layers from docs/cli/index.html & docs/cli/commands/index.html)
      for (const rel of [
        path.join("docs", "cli", "index.html"),
        path.join("docs", "cli", "commands", "index.html"),
      ]) {
        const p = path.join(tempRoot, rel);
        const html = await fs.readFile(p, "utf8");
        await fs.writeFile(p, html.replaceAll("verify-layers", "redacted-cmd"), "utf8");
      }

      // 3. Seed broken relative link and stale $continuous reference in docs/index.html
      const indexPath = path.join(tempRoot, "docs", "index.html");
      const indexHtml = await fs.readFile(indexPath, "utf8");
      await fs.writeFile(
        indexPath,
        indexHtml +
          '\n<a href="./commands/non-existent-page/">Broken</a>\n<p>Run $continuous now.</p>\n',
        "utf8"
      );

      const report = await checkDocsCompleteness(tempRoot);
      assert.equal(report.ok, false);
      assert.ok(report.missingSidebarFiles.includes("commands/idea"), "should flag missing commands/idea");
      assert.equal(
        report.skillRows.find((r) => r.name === "idea")?.status,
        "MISSING",
        "should mark idea skill row MISSING"
      );
      assert.equal(
        report.cliRows.find((r) => r.command === "verify-layers")?.status,
        "MISSING",
        "should mark verify-layers CLI row MISSING"
      );
      assert.ok(
        report.brokenLinks.some((b) => b.includes("non-existent-page")),
        "should detect broken relative href"
      );
      assert.ok(
        report.staleRefs.some((s) => s.includes("$continuous")),
        "should detect stale $continuous command"
      );
    } finally {
      await fs.rm(tempRoot, { recursive: true, force: true });
    }
  });
});
