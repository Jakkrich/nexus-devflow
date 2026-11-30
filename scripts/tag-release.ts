import fsSync from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import { execFileSync, execSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import {
  evaluateReleaseReadiness,
  extractChangelogVersionSection,
  type ReleaseReadinessReport
} from "./check-release-readiness.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const defaultProjectRoot = path.resolve(__dirname, "..");

export interface PreflightCheckResult {
  readonly id: string;
  readonly name: string;
  readonly ok: boolean;
  readonly message: string;
}

export interface TagReleasePreflightOptions {
  readonly targetVersion?: string;
  readonly typeOrVersion?: string;
  readonly gitStatus?: () => string | Promise<string>;
  readonly activeBranch?: () => string | Promise<string>;
  readonly tagExists?: (tag: string) => boolean | Promise<boolean>;
  readonly runGitCommand?: (args: readonly string[], cwd: string) => string | Promise<string>;
}

export interface TagReleasePreflightResult {
  readonly ok: boolean;
  readonly targetVersion: string;
  readonly checks: PreflightCheckResult[];
}

export interface TagReleaseOptions {
  readonly typeOrVersion?: string;
  readonly summary?: string;
  readonly push?: boolean;
  readonly dryRun?: boolean;
  readonly verifyOnly?: boolean;
  readonly projectRoot?: string;
  readonly execCommand?: (command: string, cwd: string) => void | Promise<void>;
  readonly evaluateReadiness?: (projectRoot: string) => Promise<ReleaseReadinessReport>;
  readonly preflightDeps?: Omit<TagReleasePreflightOptions, "targetVersion" | "typeOrVersion">;
  readonly runGitCommand?: (args: readonly string[], cwd: string) => string | Promise<string>;
}

function parseSemver(version: string): { major: number; minor: number; patch: number } {
  const match = version.match(/^(\d+)\.(\d+)\.(\d+)/);
  if (!match) {
    throw new Error(`Invalid semver version: ${version}`);
  }
  return {
    major: parseInt(match[1], 10),
    minor: parseInt(match[2], 10),
    patch: parseInt(match[3], 10)
  };
}

const SEMVER_INPUT_PATTERN = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;

export function calculateNextVersion(currentVersion: string, bumpType: string = "patch"): string {
  const { major, minor, patch } = parseSemver(currentVersion);
  const normalized = bumpType.trim().toLowerCase();

  if (normalized === "patch") {
    return `${major}.${minor}.${patch + 1}`;
  }
  if (normalized === "minor") {
    return `${major}.${minor + 1}.0`;
  }
  if (normalized === "major") {
    return `${major + 1}.0.0`;
  }
  const explicitVersion = bumpType.trim().replace(/^v/i, "");
  if (SEMVER_INPUT_PATTERN.test(explicitVersion)) {
    return explicitVersion;
  }

  throw new Error(
    `Unknown bump type or invalid version: "${bumpType}". Use patch, minor, major, or explicit X.Y.Z.`
  );
}

function defaultRunGitCommand(args: readonly string[], cwd: string): string {
  return execFileSync("git", [...args], {
    cwd,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"]
  });
}

function defaultExecCommand(command: string, cwd: string): void {
  execSync(command, { cwd, stdio: "inherit" });
}

async function checkCleanWorkingTree(
  gitStatusFn: () => string | Promise<string>
): Promise<PreflightCheckResult> {
  try {
    const statusOutput = (await gitStatusFn()).trim();
    if (statusOutput.length === 0) {
      return {
        id: "clean_working_tree",
        name: "Clean Working Tree",
        ok: true,
        message: "Git working tree is clean."
      };
    }
    const dirtyLines = statusOutput.split(/\r?\n/).filter(Boolean);
    return {
      id: "clean_working_tree",
      name: "Clean Working Tree",
      ok: false,
      message: `Working tree is dirty (${dirtyLines.length} change(s)): ${dirtyLines.slice(0, 5).join(", ")}`
    };
  } catch (err: unknown) {
    return {
      id: "clean_working_tree",
      name: "Clean Working Tree",
      ok: false,
      message: `Unable to inspect git working tree: ${err instanceof Error ? err.message : String(err)}`
    };
  }
}

async function checkMainBranch(
  activeBranchFn: () => string | Promise<string>
): Promise<PreflightCheckResult> {
  try {
    const branch = (await activeBranchFn()).trim();
    if (branch === "main") {
      return {
        id: "main_branch",
        name: "Active Branch is main",
        ok: true,
        message: 'Active branch is "main".'
      };
    }
    return {
      id: "main_branch",
      name: "Active Branch is main",
      ok: false,
      message: `Active branch must be "main" (found "${branch || "unknown"}").`
    };
  } catch (err: unknown) {
    return {
      id: "main_branch",
      name: "Active Branch is main",
      ok: false,
      message: `Active branch must be "main" (detached HEAD or git error: ${err instanceof Error ? err.message : String(err)}).`
    };
  }
}

async function checkZeroActiveRuns(projectRoot: string): Promise<PreflightCheckResult> {
  const contextDir = path.join(projectRoot, "devflow", "context");
  if (!fsSync.existsSync(contextDir)) {
    return {
      id: "zero_active_runs",
      name: "Zero Unarchived Contexts",
      ok: true,
      message: "No devflow/context/ directory present."
    };
  }

  const entries = await fs.readdir(contextDir, { withFileTypes: true });
  const activeDirs = entries
    .filter((entry) => entry.isDirectory() && !entry.name.startsWith("."))
    .map((entry) => entry.name)
    .sort();

  if (activeDirs.length === 0) {
    return {
      id: "zero_active_runs",
      name: "Zero Unarchived Contexts",
      ok: true,
      message: "Zero unarchived task workspaces under devflow/context/."
    };
  }

  return {
    id: "zero_active_runs",
    name: "Zero Unarchived Contexts",
    ok: false,
    message: `Found unarchived task workspace(s) under devflow/context/: ${activeDirs.join(", ")}. Run /complete first.`
  };
}

const ALLOWED_EMPTY_LOCK_CELLS = new Set(["", "—", "-", "no active tasks"]);

async function checkAiHandoffLock(projectRoot: string): Promise<PreflightCheckResult> {
  const handoffPath = path.join(projectRoot, "AI_HANDOFF.md");
  if (!fsSync.existsSync(handoffPath)) {
    return {
      id: "ai_handoff_lock",
      name: "AI_HANDOFF.md Active Lock Cleared",
      ok: true,
      message: "AI_HANDOFF.md not present; no active lock."
    };
  }

  const raw = (await fs.readFile(handoffPath, "utf8")).replace(/^\uFEFF/, "");
  const sectionMatch = /^##\s*2\.\s*Active Lock\b[^\r\n]*$/mi.exec(raw);
  if (!sectionMatch) {
    return {
      id: "ai_handoff_lock",
      name: "AI_HANDOFF.md Active Lock Cleared",
      ok: true,
      message: "AI_HANDOFF.md has no §2 Active Lock section."
    };
  }

  const afterHeader = raw.slice(sectionMatch.index + sectionMatch[0].length);
  const nextBoundary = /^(?:##\s|---+\s*$)/m.exec(afterHeader);
  const sectionBody = nextBoundary ? afterHeader.slice(0, nextBoundary.index) : afterHeader;

  const tableLines = sectionBody
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.startsWith("|"));

  const lockedRows: string[] = [];
  let seenHeader = false;
  for (const line of tableLines) {
    const cells = line
      .replace(/^\|/, "")
      .replace(/\|$/, "")
      .split("|")
      .map((cell) => cell.trim());

    const isSeparatorRow = cells.every((cell) => /^:?-+:?$/.test(cell) || cell === "");
    if (!seenHeader) {
      seenHeader = true;
      continue;
    }
    if (isSeparatorRow) {
      continue;
    }

    const hasActiveValue = cells.some((cell) => {
      const normalized = cell.replace(/^`|`$/g, "").trim().toLowerCase();
      return !ALLOWED_EMPTY_LOCK_CELLS.has(normalized);
    });
    if (hasActiveValue) {
      lockedRows.push(line);
    }
  }

  if (lockedRows.length === 0) {
    return {
      id: "ai_handoff_lock",
      name: "AI_HANDOFF.md Active Lock Cleared",
      ok: true,
      message: "AI_HANDOFF.md §2 Active Lock is cleared."
    };
  }

  return {
    id: "ai_handoff_lock",
    name: "AI_HANDOFF.md Active Lock Cleared",
    ok: false,
    message: `AI_HANDOFF.md §2 Active Lock still has ${lockedRows.length} active row(s): ${lockedRows[0]}`
  };
}

async function checkChangelogReady(
  projectRoot: string,
  targetVersion: string
): Promise<PreflightCheckResult> {
  const changelogPath = path.join(projectRoot, "CHANGELOG.md");
  if (!fsSync.existsSync(changelogPath)) {
    return {
      id: "changelog_ready",
      name: "CHANGELOG.md Release Section",
      ok: false,
      message: `CHANGELOG.md is missing; cannot verify section "## [${targetVersion}]".`
    };
  }

  const changelogRaw = (await fs.readFile(changelogPath, "utf8")).replace(/^\uFEFF/, "");
  const section = extractChangelogVersionSection(changelogRaw, targetVersion);
  if (!section) {
    return {
      id: "changelog_ready",
      name: "CHANGELOG.md Release Section",
      ok: false,
      message: `CHANGELOG.md is missing section "## [${targetVersion}]". Write real release notes before tagging.`
    };
  }

  const bodyLines = section.split(/\r?\n/).slice(1);
  const contentLines = bodyLines
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.startsWith("#"));

  const isEmpty = contentLines.length === 0;
  const isGenericPlaceholder =
    contentLines.length === 1 && /^[-*]\s*Release\s+v?\d+\.\d+\.\d+\b/i.test(contentLines[0]);

  if (isEmpty || isGenericPlaceholder) {
    return {
      id: "changelog_ready",
      name: "CHANGELOG.md Release Section",
      ok: false,
      message: `CHANGELOG.md [${targetVersion}] contains only a generic placeholder or empty body.`
    };
  }

  const hasMigration = /migrat/i.test(section);
  const hasRollback = /rollback/i.test(section);
  if (!hasMigration || !hasRollback) {
    return {
      id: "changelog_ready",
      name: "CHANGELOG.md Release Section",
      ok: false,
      message: `CHANGELOG.md [${targetVersion}] must document both Migration and Rollback guidance.`
    };
  }

  return {
    id: "changelog_ready",
    name: "CHANGELOG.md Release Section",
    ok: true,
    message: `CHANGELOG.md [${targetVersion}] has release notes with Migration and Rollback guidance.`
  };
}

async function checkUniqueGitTag(
  tag: string,
  tagExistsFn: (tag: string) => boolean | Promise<boolean>
): Promise<PreflightCheckResult> {
  const exists = await tagExistsFn(tag);
  if (!exists) {
    return {
      id: "unique_git_tag",
      name: "Unique Git Tag",
      ok: true,
      message: `Git tag "${tag}" does not exist yet.`
    };
  }
  return {
    id: "unique_git_tag",
    name: "Unique Git Tag",
    ok: false,
    message: `Git tag "${tag}" already exists.`
  };
}

export async function runReleasePreflight(
  projectRoot: string,
  options: TagReleasePreflightOptions = {}
): Promise<TagReleasePreflightResult> {
  const pkgPath = path.join(projectRoot, "package.json");
  let targetVersion = options.targetVersion;
  if (!targetVersion) {
    const pkg = JSON.parse(await fs.readFile(pkgPath, "utf8")) as { version: string };
    targetVersion = options.typeOrVersion
      ? calculateNextVersion(pkg.version, options.typeOrVersion)
      : pkg.version;
  }

  const tag = `v${targetVersion}`;
  const gitRunner = options.runGitCommand ?? defaultRunGitCommand;
  const gitStatusFn = options.gitStatus ?? (() => gitRunner(["status", "--porcelain"], projectRoot));
  const activeBranchFn =
    options.activeBranch ?? (() => gitRunner(["symbolic-ref", "--short", "HEAD"], projectRoot));
  const tagExistsFn =
    options.tagExists ??
    (async (candidateTag: string) => {
      try {
        await gitRunner(["rev-parse", "--verify", `refs/tags/${candidateTag}`], projectRoot);
        return true;
      } catch {
        return false;
      }
    });

  const checks: PreflightCheckResult[] = [
    await checkCleanWorkingTree(gitStatusFn),
    await checkMainBranch(activeBranchFn),
    await checkZeroActiveRuns(projectRoot),
    await checkAiHandoffLock(projectRoot),
    await checkChangelogReady(projectRoot, targetVersion),
    await checkUniqueGitTag(tag, tagExistsFn)
  ];

  return {
    ok: checks.every((check) => check.ok),
    targetVersion,
    checks
  };
}

async function updateLockstepManifests(root: string, newVersion: string): Promise<string[]> {
  const stagedFiles: string[] = [];

  // 1. Update root package.json
  const pkgPath = path.join(root, "package.json");
  const pkg = JSON.parse(await fs.readFile(pkgPath, "utf8")) as { version: string };
  pkg.version = newVersion;
  await fs.writeFile(pkgPath, JSON.stringify(pkg, null, 2) + "\n", "utf8");
  stagedFiles.push("package.json");
  console.log(`✔ Updated root package.json -> ${newVersion}`);

  // 2. Update packages/create-nexus-devflow/package.json
  const subPkgRel = path.posix.join("packages", "create-nexus-devflow", "package.json");
  const subPkgPath = path.join(root, "packages", "create-nexus-devflow", "package.json");
  if (fsSync.existsSync(subPkgPath)) {
    const subPkg = JSON.parse(await fs.readFile(subPkgPath, "utf8")) as { version: string };
    subPkg.version = newVersion;
    await fs.writeFile(subPkgPath, JSON.stringify(subPkg, null, 2) + "\n", "utf8");
    stagedFiles.push(subPkgRel);
    console.log(`✔ Updated ${subPkgRel} -> ${newVersion}`);
  }

  // 3. Update packages/nexus-devflow/package.json
  const nexusPkgRel = path.posix.join("packages", "nexus-devflow", "package.json");
  const nexusPkgPath = path.join(root, "packages", "nexus-devflow", "package.json");
  if (fsSync.existsSync(nexusPkgPath)) {
    const nexusPkg = JSON.parse(await fs.readFile(nexusPkgPath, "utf8")) as {
      version: string;
      dependencies?: Record<string, string>;
    };
    nexusPkg.version = newVersion;
    if (nexusPkg.dependencies?.["@jakkrichm/create-nexus-devflow"]) {
      nexusPkg.dependencies["@jakkrichm/create-nexus-devflow"] = newVersion;
    }
    await fs.writeFile(nexusPkgPath, JSON.stringify(nexusPkg, null, 2) + "\n", "utf8");
    stagedFiles.push(nexusPkgRel);
    console.log(`✔ Updated ${nexusPkgRel} -> ${newVersion}`);
  }

  // 4. Update .nexus/nexus-devflow.json
  const manifestRel = path.posix.join(".nexus", "nexus-devflow.json");
  const manifestPath = path.join(root, ".nexus", "nexus-devflow.json");
  if (fsSync.existsSync(manifestPath)) {
    const manifest = JSON.parse(await fs.readFile(manifestPath, "utf8")) as { version: string };
    manifest.version = newVersion;
    await fs.writeFile(manifestPath, JSON.stringify(manifest, null, 2) + "\n", "utf8");
    stagedFiles.push(manifestRel);
    console.log(`✔ Updated ${manifestRel} -> ${newVersion}`);
  }

  if (fsSync.existsSync(path.join(root, "CHANGELOG.md"))) {
    stagedFiles.push("CHANGELOG.md");
  }

  return stagedFiles;
}

export async function tagRelease(
  options: TagReleaseOptions = {}
): Promise<{ oldVersion: string; newVersion: string; tag: string }> {
  const root = options.projectRoot ?? defaultProjectRoot;
  const evaluateReadiness = options.evaluateReadiness ?? evaluateReleaseReadiness;
  const execCommand = options.execCommand ?? defaultExecCommand;
  const gitRunner = options.runGitCommand ?? defaultRunGitCommand;

  const pkgPath = path.join(root, "package.json");
  const pkg = JSON.parse(await fs.readFile(pkgPath, "utf8")) as { version: string };
  const oldVersion = pkg.version;

  if (options.verifyOnly) {
    const report = await evaluateReadiness(root);
    for (const check of report.checks) {
      console.log(`  [${check.ok ? "OK" : "FAIL"}] ${check.name}: ${check.message}`);
    }
    if (!report.ok) {
      throw new Error(`Release readiness gate failed for version ${oldVersion}.`);
    }
    return { oldVersion, newVersion: oldVersion, tag: `v${oldVersion}` };
  }

  const newVersion = calculateNextVersion(oldVersion, options.typeOrVersion || "patch");
  const tag = `v${newVersion}`;
  const today = new Date().toISOString().slice(0, 10);
  const summary = options.summary || `Release ${tag}`;

  console.log(`\n🚀 Nexus-DevFlow Release Manager`);
  console.log(`   Current version : ${oldVersion}`);
  console.log(`   New version     : ${newVersion} (${tag})`);
  console.log(`   Date            : ${today}\n`);

  const preflight = await runReleasePreflight(root, {
    targetVersion: newVersion,
    ...options.preflightDeps,
    runGitCommand: options.preflightDeps?.runGitCommand ?? options.runGitCommand
  });

  for (const check of preflight.checks) {
    console.log(`  [${check.ok ? "OK" : "FAIL"}] ${check.name}: ${check.message}`);
  }

  if (!preflight.ok) {
    const failedSummary = preflight.checks
      .filter((check) => !check.ok)
      .map((check) => `${check.name}: ${check.message}`)
      .join("; ");
    throw new Error(`Release pre-flight checks failed: ${failedSummary}`);
  }

  if (options.dryRun) {
    console.log(
      `\n[DRY-RUN] Pre-flight passed. Would bump 4 manifests to ${newVersion}, run npm run check, npm test, evaluateReleaseReadiness, commit, and tag ${tag}.`
    );
    return { oldVersion, newVersion, tag };
  }

  // 1-4. Bump 4 lockstep manifests (CHANGELOG.md is verified pre-written, never auto-inserted)
  const filesToStage = await updateLockstepManifests(root, newVersion);

  // 5. Run Full Verification Gates BEFORE commit & tag
  console.log(`\n⏳ Running verification suites before commit & tag...`);
  await execCommand("npm run check", root);
  await execCommand("npm test", root);
  const readinessReport = await evaluateReadiness(root);
  for (const check of readinessReport.checks) {
    console.log(`  [${check.ok ? "OK" : "FAIL"}] ${check.name}: ${check.message}`);
  }
  if (!readinessReport.ok) {
    throw new Error(`Release readiness gate failed for version ${newVersion}.`);
  }

  // 6. Git commit (array args via execFileSync)
  console.log(`\n📦 Committing release files...`);
  await gitRunner(["add", ...filesToStage], root);
  await gitRunner(["commit", "-m", `chore(release): bump version to ${tag}`], root);
  console.log(`✔ Created commit for ${tag}`);

  // 7. Git tag (array args via execFileSync)
  await gitRunner(["tag", "-a", tag, "-m", summary], root);
  console.log(`✔ Created annotated Git tag ${tag}`);

  // 8. Git push (array args via execFileSync)
  if (options.push !== false) {
    console.log(`\n🚀 Pushing to origin main ${tag}...`);
    await gitRunner(["push", "origin", "main", tag], root);
    console.log(`\n🎉 Successfully pushed ${tag} to GitHub! CI/CD workflow triggered.`);
  }

  return { oldVersion, newVersion, tag };
}

export function parseReleaseCliArgs(args: readonly string[]): TagReleaseOptions {
  const bumpType = args.find((a) => !a.startsWith("-")) || "patch";
  const noPush = args.includes("--no-push");
  const dryRun = args.includes("--dry-run");
  const verifyOnly = args.includes("--verify-only");
  const summaryArg = args.find((a) => a.startsWith("--summary="))?.slice("--summary=".length);

  return {
    typeOrVersion: bumpType,
    push: !noPush,
    dryRun,
    verifyOnly,
    summary: summaryArg
  };
}

const isEntrypoint =
  Boolean(process.argv[1]) &&
  fsSync.realpathSync(process.argv[1]) === fsSync.realpathSync(fileURLToPath(import.meta.url));

if (isEntrypoint) {
  tagRelease(parseReleaseCliArgs(process.argv.slice(2))).catch((err: unknown) => {
    console.error(`\n✖ Release failed: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  });
}
