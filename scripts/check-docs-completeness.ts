import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { FLAT_PAGES, SIDEBAR_ITEMS } from "./build-docs-site.js";
import { loadCoreSkillInventory } from "../packages/create-nexus-devflow/lib/core-skill-inventory.js";
import { BUNDLED_EXTRAS_SKILLS } from "../packages/create-nexus-devflow/lib/skill-registry-engine.js";
import { DEVFLOW_MCP_TOOLS } from "../packages/create-nexus-devflow/lib/mcp-server-engine.js";

export interface SkillDocCoverageRow {
  name: string;
  kind: "core" | "extra" | "alias" | "repo-local";
  docSlug: string;
  hasSkillSource: boolean;
  hasDocPage: boolean;
  inSidebar: boolean;
  inSearchIndex: boolean;
  inCommandGuide: boolean;
  inSurfaceMap: boolean;
  status: "OK" | "MISSING";
  notes?: string;
}

export interface CliDocCoverageRow {
  command: string;
  documentedInCli: boolean;
  inSearchIndex: boolean;
  status: "OK" | "MISSING";
}

export interface McpDocCoverageRow {
  primitive: string;
  kind: "tool" | "resource";
  documentedInMcpPage: boolean;
  status: "OK" | "MISSING";
}

export interface DocsCompletenessReport {
  ok: boolean;
  projectRoot: string;
  skillRows: SkillDocCoverageRow[];
  cliRows: CliDocCoverageRow[];
  mcpRows: McpDocCoverageRow[];
  missingSidebarFiles: string[];
  missingSearchSlugs: string[];
  brokenLinks: string[];
  staleRefs: string[];
  errors: string[];
  summary: {
    coreSkills: { covered: number; total: number };
    extrasAndAliases: { covered: number; total: number };
    repoLocalSkills: { covered: number; total: number };
    cliCommands: { covered: number; total: number };
    mcpPrimitives: { covered: number; total: number };
    sidebarPages: number;
    brokenLinks: number;
    staleRefs: number;
  };
}

interface SearchIndexEntry {
  slug?: string;
  href?: string;
  title?: string;
  description?: string;
  section?: string;
  tags?: string[];
}

const SKILL_SLUG_OVERRIDES: Record<string, string> = {};

const RETIRED_COMMAND_DOC_SLUGS = [
  "tests",
  "verify-harness",
  "ci",
  "release",
  "rollback",
  "convert-any-to-md",
  "vendor",
  "archify",
  "diagram-design",
  "browser-tests",
] as const;

const CLI_SUBCOMMANDS = [
  "overview stamp",
  "overview check",
  "complete prepare",
  "complete archive",
  "hook install",
  "hook uninstall",
  "skill add",
  "skill list",
  "skill remove",
  "skill sync",
  "findings",
  "idea",
  "archive",
  "check-gate",
  "verify-layers",
  "doctor",
  "status",
  "update",
  "uninstall",
  "mcp",
] as const;

const STALE_DOC_PATTERNS: Array<{ pattern: RegExp; message: string }> = [
  {
    pattern: /(?:^|[\s`">])\$(?:continuous|autopilot|devflow-status|devflow-doctor)\b/,
    message: "Stale v2 Codex command reference",
  },
  {
    pattern: /(?:^|[\s`">])\/(?:autopilot|devflow-status|devflow-doctor)\b/,
    message: "Stale v2 slash command reference",
  },
  {
    pattern: /(?:^|[\s`">])\/(?:archify|diagram-design|setup-tests|browser-tests|verify-harness|convert-any-to-md|vendor|ci|release|rollback)\b/,
    message: "Retired Ultra-Clean slash command reference",
  },
  {
    pattern: /\bnpx\s+(?:@jakkrichm\/)?(?:create-)?nexus-devflow\s+(?:dashboard|studio|ui)\b/,
    message: "Retired v2 UI CLI command reference",
  },
  {
    pattern: /\bskill\s+add\s+--recommended\b/,
    message: "Removed v2 --recommended flag reference",
  },
  {
    pattern: /\bskill\s+(?:update|restore)\b/,
    message: "Removed third-party skill update/restore reference",
  },
  {
    pattern: /devflow\/\.vendor\b/,
    message: "Removed devflow/.vendor reference",
  },
];

const MIGRATION_CONTEXT_RE =
  /(?:legacy|alias|aliases|retired|migrat|replac|formerly|deprecated|mapped|คำสั่งเดิม|รองรับคำสั่งเดิม|รองรับ alias เดิม|แทน\s*\/|แทนคำสั่งเดิม|ย้าย|ประวัติ)/i;

const STALE_EXEMPT_FILES = new Set([
  "docs/updates/index.html",
  "docs/updating-devflow/index.html",
]);

function readTextSafe(filePath: string): string {
  return fs.existsSync(filePath) ? fs.readFileSync(filePath, "utf8") : "";
}

function stripHtml(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"');
}

function extractCliCommandNames(cliTsSource: string): string[] {
  const blockMatch = cliTsSource.match(/interface CliOptions\s*\{\s*command:\s*([\s\S]*?);/);
  if (!blockMatch) return [];
  return [...blockMatch[1].matchAll(/"([a-z0-9-]+)"/g)].map((m) => m[1]);
}

function extractMcpResources(mcpTsSource: string): string[] {
  return [...new Set([...mcpTsSource.matchAll(/uri:\s*"(devflow:\/\/[^"]+)"/g)].map((m) => m[1]))];
}

function extractDynamicMcpTools(mcpTsSource: string): string[] {
  return [...new Set([...mcpTsSource.matchAll(/name:\s*"(devflow_[a-z0-9_]+)"/g)].map((m) => m[1]))];
}

function collectGeneratedHtmlFiles(docsDir: string): string[] {
  const files: string[] = [];
  const topFiles = ["index.html", path.join("updates", "index.html")];
  for (const rel of topFiles) {
    const full = path.join(docsDir, rel);
    if (fs.existsSync(full)) files.push(full);
  }
  for (const page of FLAT_PAGES) {
    const full = path.join(docsDir, page.slug, "index.html");
    if (fs.existsSync(full)) files.push(full);
  }
  return files;
}

function findBrokenRelativeLinks(docsDir: string, htmlFiles: readonly string[]): string[] {
  const broken: string[] = [];
  for (const htmlFile of htmlFiles) {
    const content = fs.readFileSync(htmlFile, "utf8");
    const relFromDocs = path.relative(docsDir, htmlFile).replaceAll("\\", "/");
    const baseDir = path.dirname(htmlFile);
    for (const match of content.matchAll(/\bhref="([^"]+)"/g)) {
      const rawHref = match[1].trim();
      if (
        !rawHref ||
        rawHref.startsWith("#") ||
        rawHref.startsWith("http://") ||
        rawHref.startsWith("https://") ||
        rawHref.startsWith("mailto:") ||
        rawHref.startsWith("javascript:")
      ) {
        continue;
      }
      const cleanHref = rawHref.split("#")[0].split("?")[0];
      if (!cleanHref) continue;
      const target = path.resolve(baseDir, cleanHref);
      if (!target.startsWith(path.resolve(docsDir))) {
        broken.push(`${relFromDocs} -> ${rawHref} (escapes docs/)`);
        continue;
      }
      const existsAsFile = fs.existsSync(target) && fs.statSync(target).isFile();
      const existsAsDirIndex =
        fs.existsSync(target) &&
        fs.statSync(target).isDirectory() &&
        fs.existsSync(path.join(target, "index.html"));
      if (!existsAsFile && !existsAsDirIndex) {
        broken.push(`${relFromDocs} -> ${rawHref} (missing target)`);
      }
    }
  }
  return broken;
}

function findStaleReferences(projectRoot: string, htmlFiles: readonly string[]): string[] {
  const hits: string[] = [];
  for (const htmlFile of htmlFiles) {
    const relPath = path.relative(projectRoot, htmlFile).replaceAll("\\", "/");
    if (STALE_EXEMPT_FILES.has(relPath)) continue;
    const lines = fs.readFileSync(htmlFile, "utf8").split(/\r?\n/);
    lines.forEach((line, idx) => {
      if (MIGRATION_CONTEXT_RE.test(line)) return;
      const plain = stripHtml(line);
      if (MIGRATION_CONTEXT_RE.test(plain)) return;
      for (const rule of STALE_DOC_PATTERNS) {
        const m = rule.pattern.exec(plain);
        if (m) {
          hits.push(`${relPath}:${idx + 1}: ${rule.message} ("${m[0].trim()}")`);
        }
      }
    });
  }
  return hits;
}

export async function checkDocsCompleteness(
  projectRoot: string = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
): Promise<DocsCompletenessReport> {
  const docsDir = path.join(projectRoot, "docs");
  const errors: string[] = [];

  const manifestPath = path.join(projectRoot, "agent-bundle.manifest.json");
  const inventory = await loadCoreSkillInventory(manifestPath);

  const searchJsonPath = path.join(docsDir, "docs-search.json");
  let searchEntries: SearchIndexEntry[] = [];
  if (!fs.existsSync(searchJsonPath)) {
    errors.push("Missing docs/docs-search.json");
  } else {
    searchEntries = JSON.parse(fs.readFileSync(searchJsonPath, "utf8")) as SearchIndexEntry[];
  }
  const searchSlugSet = new Set(searchEntries.map((e) => e.slug).filter((s): s is string => Boolean(s)));

  const searchJsPath = path.join(docsDir, "js", "search-index.js");
  if (!fs.existsSync(searchJsPath)) {
    errors.push("Missing docs/js/search-index.js offline bundle");
  }

  const sidebarSlugs = new Set(SIDEBAR_ITEMS.flatMap((g) => g.items.map((i) => i.slug)));
  const missingSidebarFiles: string[] = [];
  const missingSearchSlugs: string[] = [];
  for (const slug of sidebarSlugs) {
    const pageHtml = path.join(docsDir, slug, "index.html");
    if (!fs.existsSync(pageHtml)) {
      missingSidebarFiles.push(slug);
    }
    if (!searchSlugSet.has(slug)) {
      missingSearchSlugs.push(slug);
    }
  }

  const commandGuideText = stripHtml(readTextSafe(path.join(docsDir, "command-guide", "index.html")));
  const surfaceMapText = stripHtml(readTextSafe(path.join(docsDir, "workflow-surface-map", "index.html")));
  const governanceText = stripHtml(readTextSafe(path.join(docsDir, "governance-rules", "index.html")));
  const releaseReadinessText = stripHtml(readTextSafe(path.join(docsDir, "release-readiness", "index.html")));
  const maintainerCombinedText = `${governanceText}\n${releaseReadinessText}`;

  const skillRows: SkillDocCoverageRow[] = [];

  // 1. Core Skills (from agent-bundle.manifest.json)
  for (const name of inventory.names) {
    const docSlug = SKILL_SLUG_OVERRIDES[name] || `commands/${name}`;
    const hasSkillSource = fs.existsSync(path.join(projectRoot, ".agents", "skills", name, "SKILL.md"));
    const hasDocPage = fs.existsSync(path.join(docsDir, docSlug, "index.html"));
    const inSidebar = sidebarSlugs.has(docSlug);
    const inSearchIndex = searchSlugSet.has(docSlug);
    const inCommandGuide = commandGuideText.includes(`/${name}`) || commandGuideText.includes(name);
    const inSurfaceMap = surfaceMapText.includes(name);
    const ok = hasSkillSource && hasDocPage && inSidebar && inSearchIndex && inCommandGuide && inSurfaceMap;
    skillRows.push({
      name,
      kind: "core",
      docSlug,
      hasSkillSource,
      hasDocPage,
      inSidebar,
      inSearchIndex,
      inCommandGuide,
      inSurfaceMap,
      status: ok ? "OK" : "MISSING",
    });
  }

  // 2. Bundled Opt-in Extras (from BUNDLED_EXTRAS_SKILLS)
  for (const [key, entry] of Object.entries(BUNDLED_EXTRAS_SKILLS)) {
    const kind = "extra" as const;
    const docSlug = SKILL_SLUG_OVERRIDES[key] || `commands/${key}`;
    const hasSkillSource = fs.existsSync(path.join(projectRoot, entry.subpath, "SKILL.md"));
    const hasDocPage = fs.existsSync(path.join(docsDir, docSlug, "index.html"));
    const inSidebar = sidebarSlugs.has(docSlug);
    const inSearchIndex = searchSlugSet.has(docSlug);
    const inCommandGuide = commandGuideText.includes(key);
    const inSurfaceMap = surfaceMapText.includes(key);
    const ok = hasSkillSource && hasDocPage && inSidebar && inSearchIndex && inCommandGuide && inSurfaceMap;
    skillRows.push({
      name: key,
      kind,
      docSlug,
      hasSkillSource,
      hasDocPage,
      inSidebar,
      inSearchIndex,
      inCommandGuide,
      inSurfaceMap,
      status: ok ? "OK" : "MISSING",
    });
  }

  // Verify no retired docs/commands subdirectories linger on disk
  const docsCommandsDir = path.join(docsDir, "commands");
  if (fs.existsSync(docsCommandsDir)) {
    for (const retiredSlug of RETIRED_COMMAND_DOC_SLUGS) {
      if (fs.existsSync(path.join(docsCommandsDir, retiredSlug))) {
        errors.push(`Orphan retired command docs directory exists: docs/commands/${retiredSlug}`);
      }
    }
  }

  // 3. Repo-local / Maintainer Skills in .agents/skills/
  const agentsSkillsDir = path.join(projectRoot, ".agents", "skills");
  if (fs.existsSync(agentsSkillsDir)) {
    const dirNames = fs
      .readdirSync(agentsSkillsDir, { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => d.name)
      .sort();

    for (const dirName of dirNames) {
      if (inventory.nameSet.has(dirName) || Object.hasOwn(BUNDLED_EXTRAS_SKILLS, dirName)) {
        continue;
      }
      const hasSkillSource = fs.existsSync(path.join(agentsSkillsDir, dirName, "SKILL.md"));
      const documentedInGovernance = maintainerCombinedText.includes(dirName);
      skillRows.push({
        name: dirName,
        kind: "repo-local",
        docSlug: "governance-rules",
        hasSkillSource,
        hasDocPage: documentedInGovernance,
        inSidebar: sidebarSlugs.has("governance-rules"),
        inSearchIndex: searchSlugSet.has("governance-rules"),
        inCommandGuide: true,
        inSurfaceMap: true,
        status: hasSkillSource && documentedInGovernance ? "OK" : "MISSING",
        notes: "Repo-local internal/maintainer skill",
      });
    }
  }

  // 4. CLI Commands & Subcommands (from create-nexus-devflow.ts)
  const cliBinPath = path.join(projectRoot, "packages", "create-nexus-devflow", "bin", "create-nexus-devflow.ts");
  const cliSource = readTextSafe(cliBinPath);
  const cliCommandUnion = extractCliCommandNames(cliSource);
  if (cliCommandUnion.length === 0) {
    errors.push("Could not extract CliOptions['command'] union from create-nexus-devflow.ts");
  }

  const cliHtmlCombined = [
    readTextSafe(path.join(docsDir, "cli", "index.html")),
    readTextSafe(path.join(docsDir, "cli", "commands", "index.html")),
    readTextSafe(path.join(docsDir, "cli", "status", "index.html")),
    readTextSafe(path.join(docsDir, "cli", "mcp", "index.html")),
  ]
    .map(stripHtml)
    .join("\n");

  const cliCorpusText = [
    ...searchEntries.filter((e) => e.section === "CLI").map((e) => `${e.title} ${e.description} ${(e.tags || []).join(" ")}`),
    cliHtmlCombined,
  ]
    .join("\n")
    .toLowerCase();

  const cliTargets = [...new Set([...cliCommandUnion, ...CLI_SUBCOMMANDS])];
  const cliRows: CliDocCoverageRow[] = cliTargets.map((cmd) => {
    const documentedInCli = cliHtmlCombined.toLowerCase().includes(cmd.toLowerCase());
    const inSearchIndex = cliCorpusText.includes(cmd.split(" ")[0].toLowerCase());
    return {
      command: cmd,
      documentedInCli,
      inSearchIndex,
      status: documentedInCli && inSearchIndex ? "OK" : "MISSING",
    };
  });

  // 5. MCP Tools & Resources (from mcp-server-engine.ts)
  const mcpPath = path.join(projectRoot, "packages", "create-nexus-devflow", "lib", "mcp-server-engine.ts");
  const mcpSource = readTextSafe(mcpPath);
  const mcpPageText = stripHtml(readTextSafe(path.join(docsDir, "cli", "mcp", "index.html")));
  const mcpToolNames = [...new Set([...DEVFLOW_MCP_TOOLS.map((t) => t.name), ...extractDynamicMcpTools(mcpSource)])];
  const mcpResources = extractMcpResources(mcpSource);

  const mcpRows: McpDocCoverageRow[] = [
    ...mcpToolNames.map((name) => ({
      primitive: name,
      kind: "tool" as const,
      documentedInMcpPage: mcpPageText.includes(name),
      status: mcpPageText.includes(name) ? ("OK" as const) : ("MISSING" as const),
    })),
    ...mcpResources.map((uri) => ({
      primitive: uri,
      kind: "resource" as const,
      documentedInMcpPage: mcpPageText.includes(uri),
      status: mcpPageText.includes(uri) ? ("OK" as const) : ("MISSING" as const),
    })),
  ];

  // 6. Link Integrity & Stale Command Scan
  const htmlFiles = collectGeneratedHtmlFiles(docsDir);
  const brokenLinks = findBrokenRelativeLinks(docsDir, htmlFiles);
  const staleRefs = findStaleReferences(projectRoot, htmlFiles);

  const coreRows = skillRows.filter((r) => r.kind === "core");
  const extraRows = skillRows.filter((r) => r.kind === "extra" || r.kind === "alias");
  const repoLocalRows = skillRows.filter((r) => r.kind === "repo-local");

  const ok =
    errors.length === 0 &&
    missingSidebarFiles.length === 0 &&
    missingSearchSlugs.length === 0 &&
    brokenLinks.length === 0 &&
    staleRefs.length === 0 &&
    skillRows.every((r) => r.status === "OK") &&
    cliRows.every((r) => r.status === "OK") &&
    mcpRows.every((r) => r.status === "OK");

  return {
    ok,
    projectRoot,
    skillRows,
    cliRows,
    mcpRows,
    missingSidebarFiles,
    missingSearchSlugs,
    brokenLinks,
    staleRefs,
    errors,
    summary: {
      coreSkills: {
        covered: coreRows.filter((r) => r.status === "OK").length,
        total: coreRows.length,
      },
      extrasAndAliases: {
        covered: extraRows.filter((r) => r.status === "OK").length,
        total: extraRows.length,
      },
      repoLocalSkills: {
        covered: repoLocalRows.filter((r) => r.status === "OK").length,
        total: repoLocalRows.length,
      },
      cliCommands: {
        covered: cliRows.filter((r) => r.status === "OK").length,
        total: cliRows.length,
      },
      mcpPrimitives: {
        covered: mcpRows.filter((r) => r.status === "OK").length,
        total: mcpRows.length,
      },
      sidebarPages: sidebarSlugs.size,
      brokenLinks: brokenLinks.length,
      staleRefs: staleRefs.length,
    },
  };
}

export function formatDocsCompletenessReport(report: DocsCompletenessReport): string {
  const lines: string[] = [];
  lines.push("=== Nexus-DevFlow Web Docs Completeness Evidence ===");
  lines.push(
    `Core Skills: ${report.summary.coreSkills.covered}/${report.summary.coreSkills.total} | ` +
      `Extras & Aliases: ${report.summary.extrasAndAliases.covered}/${report.summary.extrasAndAliases.total} | ` +
      `Repo-local: ${report.summary.repoLocalSkills.covered}/${report.summary.repoLocalSkills.total} | ` +
      `CLI: ${report.summary.cliCommands.covered}/${report.summary.cliCommands.total} | ` +
      `MCP: ${report.summary.mcpPrimitives.covered}/${report.summary.mcpPrimitives.total} | ` +
      `Sidebar Pages: ${report.summary.sidebarPages}`
  );
  lines.push("");
  lines.push("| Source | Kind | Doc Page | Sidebar | Search | Guide | Surface | Status |");
  lines.push("| :--- | :--- | :--- | :---: | :---: | :---: | :---: | :---: |");
  for (const row of report.skillRows) {
    lines.push(
      `| ${row.name} | ${row.kind} | ${row.docSlug} | ${row.inSidebar ? "✓" : "✗"} | ${row.inSearchIndex ? "✓" : "✗"} | ${row.inCommandGuide ? "✓" : "✗"} | ${row.inSurfaceMap ? "✓" : "✗"} | ${row.status} |`
    );
  }
  lines.push("");
  lines.push("| CLI Command / Subcommand | Documented in docs/cli/ | Search Index | Status |");
  lines.push("| :--- | :---: | :---: | :---: |");
  for (const row of report.cliRows) {
    lines.push(
      `| ${row.command} | ${row.documentedInCli ? "✓" : "✗"} | ${row.inSearchIndex ? "✓" : "✗"} | ${row.status} |`
    );
  }
  lines.push("");
  lines.push("| MCP Primitive | Kind | Documented in docs/cli/mcp/ | Status |");
  lines.push("| :--- | :--- | :---: | :---: |");
  for (const row of report.mcpRows) {
    lines.push(`| ${row.primitive} | ${row.kind} | ${row.documentedInMcpPage ? "✓" : "✗"} | ${row.status} |`);
  }

  if (report.missingSidebarFiles.length > 0) {
    lines.push(`\nMissing sidebar HTML files: ${report.missingSidebarFiles.join(", ")}`);
  }
  if (report.missingSearchSlugs.length > 0) {
    lines.push(`\nMissing search index slugs: ${report.missingSearchSlugs.join(", ")}`);
  }
  if (report.brokenLinks.length > 0) {
    lines.push(`\nBroken relative links (${report.brokenLinks.length}):\n  - ${report.brokenLinks.join("\n  - ")}`);
  }
  if (report.staleRefs.length > 0) {
    lines.push(`\nStale command references (${report.staleRefs.length}):\n  - ${report.staleRefs.join("\n  - ")}`);
  }
  if (report.errors.length > 0) {
    lines.push(`\nErrors:\n  - ${report.errors.join("\n  - ")}`);
  }
  lines.push(`\nResult: ${report.ok ? "PASS (100% Complete)" : "FAIL"}`);
  return lines.join("\n");
}

async function main(): Promise<void> {
  const args = new Set(process.argv.slice(2));
  const report = await checkDocsCompleteness();
  if (args.has("--json")) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    console.log(formatDocsCompletenessReport(report));
  }
  if (!report.ok) {
    process.exitCode = 1;
  }
}

const isEntrypoint =
  Boolean(process.argv[1]) &&
  fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url));

if (isEntrypoint) {
  main().catch((err: unknown) => {
    console.error(err instanceof Error ? err.message : String(err));
    process.exit(1);
  });
}
