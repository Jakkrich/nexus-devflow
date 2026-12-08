import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import fsSync from "node:fs";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fuzzyMatchRunId, listActiveRunContexts, parseChecklistSteps } from "./branch-context.js";
import { parseFindings } from "./findings.js";
import { readIndependentReview } from "./review.js";

export type CompletionRunType = "feature" | "fix" | "rollback";

export type CompletionArchiveErrorCode =
  | "ambiguous_run_id"
  | "archive_exists"
  | "dirty_submodule"
  | "finding_blocker"
  | "git_error"
  | "incomplete_checklist"
  | "invalid_archive"
  | "invalid_run_id"
  | "missing_run_id"
  | "missing_spec"
  | "mixed_line_endings"
  | "not_ancestor"
  | "not_git_repo"
  | "on_default_branch"
  | "review_blocked"
  | "unmerged_conflict"
  | "unsafe_symlink";

export type EolMode = "lf" | "crlf" | "mixed" | "none";

export interface SpecEolInspection {
  readonly mode: EolMode;
  readonly crlf: number;
  readonly bareLf: number;
  readonly bareCr: number;
}

/**
 * Classifies a spec's line endings.
 *
 * The archive annotation pins `specBytes`/`specSha256` over the raw bytes, and
 * `completion-recovery.md` rebuilds them by trying raw, uniform-LF and
 * uniform-CRLF candidates. That works for a uniformly LF or uniformly CRLF file,
 * but a file mixing both cannot be reconstructed after a clone on a machine with
 * `core.autocrlf=true`: no single candidate hashes to the recorded digest, and
 * the recovery contract forbids accepting a normalised digest in its place.
 * So the writer has to refuse mixed endings rather than ship an archive that
 * only looks recoverable.
 */
export function inspectSpecEol(buf: Buffer): SpecEolInspection {
  const text = buf.toString("latin1");
  const crlf = (text.match(/\r\n/g) ?? []).length;
  const bareLf = (text.match(/(^|[^\r])\n/g) ?? []).length;
  const bareCr = (text.match(/\r(?!\n)/g) ?? []).length;

  if (crlf === 0 && bareLf === 0 && bareCr === 0) {
    return { mode: "none", crlf, bareLf, bareCr };
  }
  if (crlf > 0 && bareLf === 0 && bareCr === 0) {
    return { mode: "crlf", crlf, bareLf, bareCr };
  }
  if (bareLf > 0 && crlf === 0 && bareCr === 0) {
    return { mode: "lf", crlf, bareLf, bareCr };
  }
  return { mode: "mixed", crlf, bareLf, bareCr };
}

function describeMixedEndings(relPath: string, eol: SpecEolInspection): string {
  return (
    `${relPath} mixes line endings (${eol.crlf} CRLF, ${eol.bareLf} LF-only` +
    `${eol.bareCr > 0 ? `, ${eol.bareCr} CR-only` : ""}), so the archive could not be ` +
    `recovered after a clone on a machine with core.autocrlf=true. Resave the file with a single ` +
    `line ending (an editor's "convert to LF" or "convert to CRLF") and run /complete again.`
  );
}

export interface CompletionAnnotation {
  readonly schemaVersion: 1;
  readonly specBytes: number;
  readonly specSha256: string;
  readonly branch: string;
  readonly head: string;
  readonly baseRef: string;
  readonly baseCommit: string;
  readonly sourceTree: string;
  readonly absentOptional: string[];
}

export interface PrepareCompletionArchiveOptions {
  readonly runId?: string;
  readonly baseRef?: string;
  readonly allowDefaultBranch?: boolean;
  readonly now?: Date;
}

export interface PrepareCompletionArchiveResult {
  readonly ok: boolean;
  readonly action: "prepare";
  readonly code: CompletionArchiveErrorCode | "ready";
  readonly runId: string | null;
  readonly runType: CompletionRunType | null;
  readonly destinationRelPath: string | null;
  readonly archiveExists: boolean;
  readonly annotation: CompletionAnnotation | null;
  readonly annotationLine: string | null;
  readonly message: string;
  readonly warnings: string[];
}

const RUN_ID_PATTERN = /^[a-z0-9][a-z0-9._-]{0,63}$/;
const UNMERGED_PREFIX_PATTERN = /^(DD|AU|UD|UA|DU|AA|UU)\s/;

function getErrCode(err: unknown): string | undefined {
  return typeof err === "object" && err !== null && "code" in err
    ? String((err as { code?: unknown }).code)
    : undefined;
}

function runGit(
  cwd: string,
  args: readonly string[],
  env: NodeJS.ProcessEnv = process.env
): string {
  return execFileSync("git", args, {
    cwd,
    env,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    maxBuffer: 16 * 1024 * 1024
  }).trim();
}

function gitRefExists(cwd: string, ref: string): boolean {
  try {
    execFileSync("git", ["show-ref", "--verify", "--quiet", ref], {
      cwd,
      stdio: "ignore"
    });
    return true;
  } catch {
    return false;
  }
}

/**
 * The root commit of the current branch.
 *
 * A repository whose first branch is `feature/x` has no `main` and no `master`:
 * the initial commit lives on the feature branch itself. The root commit is then
 * the only honest base, because it is the commit the branch was actually cut from.
 */
function resolveRootCommit(cwd: string): string | null {
  try {
    const root = runGit(cwd, ["rev-list", "--max-parents=0", "HEAD"]).split(/\r?\n/)[0]?.trim();
    return root ? root : null;
  } catch {
    return null;
  }
}

function resolveBaseRef(cwd: string, explicitBaseRef?: string): string | null {
  if (explicitBaseRef) {
    const normalized = explicitBaseRef.startsWith("refs/")
      ? explicitBaseRef
      : `refs/heads/${explicitBaseRef}`;
    return gitRefExists(cwd, normalized) ? normalized : null;
  }
  for (const candidate of ["refs/heads/main", "refs/heads/master"]) {
    if (gitRefExists(cwd, candidate)) {
      return candidate;
    }
  }
  return null;
}

function detectRunType(specText: string): CompletionRunType {
  if (/^\*\*Type:\*\*\s*Rollback\b/im.test(specText)) return "rollback";
  if (/^\*\*Type:\*\*\s*Fix\b/im.test(specText)) return "fix";
  return "feature";
}

function buildDestinationRelPath(runType: CompletionRunType, runId: string, now: Date): string {
  if (runType === "fix") {
    return `devflow/history/fixes/${runId}.md`;
  }
  if (runType === "rollback") {
    const datePrefix = now.toISOString().slice(0, 10);
    return `devflow/history/rollbacks/${datePrefix}-${runId}.md`;
  }
  return `devflow/history/features/${runId}.md`;
}

function failPrepare(
  code: CompletionArchiveErrorCode,
  message: string,
  extra: Partial<PrepareCompletionArchiveResult> = {}
): PrepareCompletionArchiveResult {
  return {
    ok: false,
    action: "prepare",
    code,
    runId: extra.runId ?? null,
    runType: extra.runType ?? null,
    destinationRelPath: extra.destinationRelPath ?? null,
    archiveExists: extra.archiveExists ?? false,
    annotation: extra.annotation ?? null,
    annotationLine: extra.annotationLine ?? null,
    message,
    warnings: extra.warnings ?? []
  };
}

async function resolveTargetRunId(
  projectRoot: string,
  requestedRunId?: string
): Promise<{ ok: true; runId: string } | { ok: false; code: CompletionArchiveErrorCode; message: string }> {
  if (requestedRunId) {
    const trimmed = requestedRunId.trim();
    if (!trimmed || trimmed.includes("/") || trimmed.includes("\\") || trimmed === "." || trimmed === "..") {
      return { ok: false, code: "invalid_run_id", message: `Invalid run ID "${requestedRunId}".` };
    }
    const exactDir = path.join(projectRoot, "devflow", "context", trimmed);
    try {
      const stats = await fs.lstat(exactDir);
      if (stats.isSymbolicLink()) {
        return { ok: false, code: "unsafe_symlink", message: `devflow/context/${trimmed} is a symbolic link.` };
      }
      if (stats.isDirectory() && RUN_ID_PATTERN.test(trimmed)) {
        return { ok: true, runId: trimmed };
      }
    } catch (err) {
      if (getErrCode(err) !== "ENOENT") {
        throw err;
      }
    }

    const active = await listActiveRunContexts(projectRoot);
    const matched = fuzzyMatchRunId(trimmed, active);
    if (matched && RUN_ID_PATTERN.test(matched.runId)) {
      return { ok: true, runId: matched.runId };
    }
    return {
      ok: false,
      code: "missing_spec",
      message: `No active run workspace matched "${requestedRunId}" under devflow/context/.`
    };
  }

  const active = await listActiveRunContexts(projectRoot);
  if (active.length === 0) {
    return {
      ok: false,
      code: "missing_run_id",
      message: "No active run found under devflow/context/."
    };
  }
  if (active.length > 1) {
    return {
      ok: false,
      code: "ambiguous_run_id",
      message: `Multiple active runs found (${active.map((r) => r.runId).join(", ")}). Pass <run-id> explicitly.`
    };
  }
  return { ok: true, runId: active[0].runId };
}

async function verifyOrdinaryDirectoryChain(
  projectRoot: string,
  segments: readonly string[]
): Promise<{ ok: true } | { ok: false; code: CompletionArchiveErrorCode; message: string }> {
  let current = projectRoot;
  for (const segment of segments) {
    current = path.join(current, segment);
    let stats;
    try {
      stats = await fs.lstat(current);
    } catch (err) {
      if (getErrCode(err) === "ENOENT") {
        return {
          ok: false,
          code: "missing_spec",
          message: `Missing required directory: ${path.relative(projectRoot, current).replace(/\\/g, "/")}.`
        };
      }
      throw err;
    }
    if (stats.isSymbolicLink()) {
      return {
        ok: false,
        code: "unsafe_symlink",
        message: `${path.relative(projectRoot, current).replace(/\\/g, "/")} is a symbolic link and cannot be trusted.`
      };
    }
    if (!stats.isDirectory()) {
      return {
        ok: false,
        code: "missing_spec",
        message: `${path.relative(projectRoot, current).replace(/\\/g, "/")} is not a directory.`
      };
    }
  }
  return { ok: true };
}

async function checkDestinationState(
  projectRoot: string,
  destinationRelPath: string
): Promise<{ ok: true; exists: boolean } | { ok: false; code: CompletionArchiveErrorCode; message: string }> {
  const parts = destinationRelPath.split("/");
  let current = projectRoot;
  for (let i = 0; i < parts.length - 1; i += 1) {
    current = path.join(current, parts[i]);
    try {
      const stats = await fs.lstat(current);
      if (stats.isSymbolicLink()) {
        return {
          ok: false,
          code: "unsafe_symlink",
          message: `${parts.slice(0, i + 1).join("/")} is a symbolic link and cannot be trusted.`
        };
      }
      if (!stats.isDirectory()) {
        return {
          ok: false,
          code: "invalid_archive",
          message: `${parts.slice(0, i + 1).join("/")} is not a directory.`
        };
      }
    } catch (err) {
      if (getErrCode(err) === "ENOENT") {
        return { ok: true, exists: false };
      }
      throw err;
    }
  }

  try {
    const destStats = await fs.lstat(path.join(projectRoot, destinationRelPath));
    if (destStats.isSymbolicLink()) {
      return {
        ok: false,
        code: "unsafe_symlink",
        message: `${destinationRelPath} is a symbolic link.`
      };
    }
    return { ok: true, exists: true };
  } catch (err) {
    if (getErrCode(err) === "ENOENT") {
      return { ok: true, exists: false };
    }
    throw err;
  }
}

function hasPathInGitTree(cwd: string, treeish: string, relPath: string): boolean {
  const out = runGit(cwd, ["ls-tree", "-r", "--name-only", treeish, "--", relPath]);
  return out.length > 0;
}

function captureTemporarySourceTree(projectRoot: string): string {
  const tempDir = fsSync.mkdtempSync(path.join(os.tmpdir(), "devflow-completion-"));
  const env = { ...process.env, GIT_INDEX_FILE: path.join(tempDir, "index") };
  try {
    runGit(projectRoot, ["read-tree", "HEAD"], env);
    runGit(projectRoot, ["add", "-A", "--", "."], env);
    return runGit(projectRoot, ["write-tree"], env);
  } finally {
    fsSync.rmSync(tempDir, { recursive: true, force: true });
  }
}

/**
 * Compute completion archive metadata, temporary-index `sourceTree`, `absentOptional`,
 * and destination path without mutating tracked repository files or the real Git index.
 */
export async function prepareCompletionArchive(
  projectRoot: string,
  options: PrepareCompletionArchiveOptions = {}
): Promise<PrepareCompletionArchiveResult> {
  const resolvedRoot = path.resolve(projectRoot);

  try {
    const inside = runGit(resolvedRoot, ["rev-parse", "--is-inside-work-tree"]);
    if (inside !== "true") {
      return failPrepare("not_git_repo", "Target directory is not inside a Git work tree.");
    }
  } catch {
    return failPrepare("not_git_repo", "Target directory is not a Git repository.");
  }

  const runResolution = await resolveTargetRunId(resolvedRoot, options.runId);
  if (!runResolution.ok) {
    return failPrepare(runResolution.code, runResolution.message);
  }
  const runId = runResolution.runId;

  const dirSafety = await verifyOrdinaryDirectoryChain(resolvedRoot, ["devflow", "context", runId]);
  if (!dirSafety.ok) {
    return failPrepare(dirSafety.code, dirSafety.message, { runId });
  }

  const specRelPath = `devflow/context/${runId}/spec.md`;
  const specAbsPath = path.join(resolvedRoot, specRelPath);
  let specStats;
  try {
    specStats = await fs.lstat(specAbsPath);
  } catch (err) {
    if (getErrCode(err) === "ENOENT") {
      return failPrepare("missing_spec", `Missing living spec: ${specRelPath}.`, { runId });
    }
    throw err;
  }
  if (specStats.isSymbolicLink()) {
    return failPrepare("unsafe_symlink", `${specRelPath} is a symbolic link and cannot be archived.`, { runId });
  }
  if (!specStats.isFile()) {
    return failPrepare("missing_spec", `${specRelPath} is not a regular file.`, { runId });
  }

  let branch: string;
  let head: string;
  try {
    branch = runGit(resolvedRoot, ["symbolic-ref", "HEAD"]);
    head = runGit(resolvedRoot, ["rev-parse", "HEAD"]);
  } catch (err) {
    return failPrepare(
      "git_error",
      `Failed to resolve current branch or HEAD: ${err instanceof Error ? err.message : String(err)}`,
      { runId }
    );
  }

  const warnings: string[] = [];
  const detectedBaseRef = resolveBaseRef(resolvedRoot, options.baseRef);
  let baseRef: string;
  if (detectedBaseRef) {
    baseRef = detectedBaseRef;
  } else {
    // A repository whose first branch is `feature/x` has no main/master at all.
    // The root commit is the closest honest base: it is reachable from HEAD and
    // it is what the branch was actually cut from. Say so instead of failing.
    if (options.baseRef) {
      return failPrepare(
        "git_error",
        `Base ref "${options.baseRef}" does not exist. Create it first: git branch ${options.baseRef.replace(/^refs\/heads\//, "")} $(git rev-list --max-parents=0 HEAD)`,
        { runId }
      );
    }
    const rootCommit = resolveRootCommit(resolvedRoot);
    if (!rootCommit) {
      return failPrepare(
        "git_error",
        "Could not locate a base branch (refs/heads/main, refs/heads/master) or a root commit. Create one first: git branch main $(git rev-list --max-parents=0 HEAD)",
        { runId }
      );
    }
    baseRef = rootCommit;
    warnings.push(
      `No local main/master branch found; using the root commit ${rootCommit.slice(0, 7)} as the base for this archive.`
    );
  }

  if (!options.allowDefaultBranch && (branch === baseRef || branch === "refs/heads/main" || branch === "refs/heads/master")) {
    return failPrepare(
      "on_default_branch",
      `Refusing completion preparation directly on default branch (${branch}).`,
      { runId }
    );
  }

  const baseCommit = runGit(resolvedRoot, ["rev-parse", baseRef]);
  try {
    execFileSync("git", ["merge-base", "--is-ancestor", baseCommit, head], {
      cwd: resolvedRoot,
      stdio: "ignore"
    });
  } catch {
    return failPrepare(
      "not_ancestor",
      `Base commit ${baseCommit.slice(0, 7)} (${baseRef}) is not an ancestor of HEAD (${head.slice(0, 7)}). Reconcile branch history first.`,
      { runId }
    );
  }

  const porcelain = runGit(resolvedRoot, ["status", "--porcelain=v1"]);
  if (porcelain.split(/\r?\n/).some((line) => UNMERGED_PREFIX_PATTERN.test(line))) {
    return failPrepare("unmerged_conflict", "Resolve Git merge conflicts before preparing completion archive.", { runId });
  }

  if (fsSync.existsSync(path.join(resolvedRoot, ".gitmodules"))) {
    try {
      const subStatus = runGit(resolvedRoot, ["submodule", "status"]);
      if (subStatus.split(/\r?\n/).some((line) => line.startsWith("+") || line.startsWith("U") || line.startsWith("-"))) {
        return failPrepare("dirty_submodule", "Dirty or uninitialized Git submodule cannot support completion proof.", { runId });
      }
    } catch {
      return failPrepare("dirty_submodule", "Failed to verify Git submodule state.", { runId });
    }
  }

  const specBuf = await fs.readFile(specAbsPath);
  const specEol = inspectSpecEol(specBuf);
  if (specEol.mode === "mixed") {
    return failPrepare("mixed_line_endings", describeMixedEndings(specRelPath, specEol), { runId });
  }
  const specBytes = specBuf.length;
  const specSha256 = createHash("sha256").update(specBuf).digest("hex");
  const runType = detectRunType(specBuf.toString("utf8"));

  // Archiving a spec whose checklist still has open steps hides the work that is
  // left. The gate already blocks such a run, so the archive must refuse too
  // instead of filing an unfinished spec as delivered. Nested parents whose
  // children are all ticked count as done (`parseChecklistSteps` resolves that).
  const checklist = parseChecklistSteps(specBuf.toString("utf8"));
  const openSteps = checklist.filter((step) => !step.checked);
  if (openSteps.length > 0) {
    const preview = openSteps
      .slice(0, 3)
      .map((step) => `line ${step.line}: ${step.title}`)
      .join("; ");
    return failPrepare(
      "incomplete_checklist",
      `Living spec still has ${openSteps.length} unchecked step(s) (${preview}). Finish them and re-run verification before archiving.`,
      { runId, runType }
    );
  }

  const destinationRelPath = buildDestinationRelPath(runType, runId, options.now ?? new Date());

  const destCheck = await checkDestinationState(resolvedRoot, destinationRelPath);
  if (!destCheck.ok) {
    return failPrepare(destCheck.code, destCheck.message, {
      runId,
      runType,
      destinationRelPath
    });
  }

  const sourceTree = captureTemporarySourceTree(resolvedRoot);

  const absentOptional: string[] = [];
  for (const name of ["findings.md", "review.md"] as const) {
    const rel = `devflow/context/${runId}/${name}`;
    const abs = path.join(resolvedRoot, rel);
    let existsOnDisk = true;
    try {
      await fs.lstat(abs);
    } catch (err) {
      if (getErrCode(err) === "ENOENT") {
        existsOnDisk = false;
      } else {
        throw err;
      }
    }
    if (!existsOnDisk && !hasPathInGitTree(resolvedRoot, head, rel) && !hasPathInGitTree(resolvedRoot, sourceTree, rel)) {
      absentOptional.push(rel);
    }
  }

  const annotation: CompletionAnnotation = {
    schemaVersion: 1,
    specBytes,
    specSha256,
    branch,
    head,
    baseRef,
    baseCommit,
    sourceTree,
    absentOptional
  };
  const annotationLine = `<!-- devflow:completion ${JSON.stringify(annotation)} -->`;

  return {
    ok: true,
    action: "prepare",
    code: "ready",
    runId,
    runType,
    destinationRelPath,
    archiveExists: destCheck.exists,
    annotation,
    annotationLine,
    message: destCheck.exists
      ? `Prepared completion metadata for ${runId}; destination ${destinationRelPath} already exists (enter recovery).`
      : `Prepared completion metadata for ${runId} -> ${destinationRelPath} (sourceTree ${sourceTree.slice(0, 12)}).`,
    warnings
  };
}

export interface BuildCompletionArchiveOptions {
  readonly specBuffer: Buffer;
  readonly annotationLine: string;
  readonly findingsSection?: string | null;
  readonly independentReviewSection?: string | null;
  readonly tryGuideSection?: string | null;
}

export interface ExecuteCompletionArchiveOptions extends PrepareCompletionArchiveOptions {
  readonly tryGuideFile?: string;
  readonly dryRun?: boolean;
}

export interface ExecuteCompletionArchiveResult {
  readonly ok: boolean;
  readonly action: "archive";
  readonly code: CompletionArchiveErrorCode | "archived";
  readonly runId: string | null;
  readonly runType: CompletionRunType | null;
  readonly destinationRelPath: string | null;
  readonly written: boolean;
  readonly dryRun: boolean;
  readonly bytes: number;
  readonly annotation: CompletionAnnotation | null;
  readonly message: string;
  readonly warnings: string[];
  /**
   * Ledger/bookkeeping work `complete/SKILL.md` still expects after the archive
   * file exists. Empty when the run is fully wrapped up.
   */
  readonly remainingSteps: string[];
}

function normalizeSectionHeading(heading: string, body: string): string {
  const trimmed = body.trim();
  if (!trimmed) return "";
  const escaped = heading.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  if (new RegExp(`^##\\s+${escaped}\\b`, "i").test(trimmed)) {
    return trimmed;
  }
  return `## ${heading}\n\n${trimmed}`;
}

/**
 * Assemble the complete archive buffer starting with exact raw spec bytes,
 * two LF bytes, the single-line completion annotation, and optional sections.
 */
export function buildCompletionArchiveBuffer(options: BuildCompletionArchiveOptions): Buffer {
  const parts: Buffer[] = [
    options.specBuffer,
    Buffer.from(`\n\n${options.annotationLine}\n`, "utf8")
  ];

  const optionalSections = [
    options.findingsSection ? normalizeSectionHeading("Findings", options.findingsSection) : "",
    options.independentReviewSection
      ? normalizeSectionHeading("Independent review", options.independentReviewSection)
      : "",
    options.tryGuideSection ? normalizeSectionHeading("Try it now", options.tryGuideSection) : ""
  ].filter(Boolean);

  for (const section of optionalSections) {
    parts.push(Buffer.from(`\n${section}\n`, "utf8"));
  }

  return Buffer.concat(parts);
}

function extractFindingsEntries(findingsMarkdown: string): string {
  const lines = findingsMarkdown.split(/\r?\n/);
  const firstEntryIdx = lines.findIndex((line) => /^###\s+/.test(line));
  if (firstEntryIdx === -1) return "";
  return lines.slice(firstEntryIdx).join("\n").trim();
}

function extractReviewBody(reviewMarkdown: string): string {
  const withoutH1 = reviewMarkdown.replace(/^#\s+Independent Review\s*(?:\r?\n)+/i, "");
  return withoutH1.trim();
}

/**
 * Lists the bookkeeping `complete/SKILL.md` still expects after the archive file
 * exists, computed from the workspace as it is now.
 *
 * These are reported rather than performed on purpose: a wrong build-plan tick
 * silently credits someone else's item, and fix/rollback runs have no build-plan
 * number at all. The caller gets an actionable line instead of a guess.
 */
async function collectRemainingSteps(
  projectRoot: string,
  runId: string,
  runType: CompletionRunType
): Promise<string[]> {
  const steps: string[] = [];

  if (runType === "feature") {
    const buildPlanPath = path.join(projectRoot, "devflow", "build-plan.md");
    const planText = await fs.readFile(buildPlanPath, "utf8").catch(() => null);
    const rawItemNumber = /^(\d+)/.exec(runId)?.[1];
    // `001-demo` maps to build-plan item `1`: the run id pads to three digits but
    // the plan numbers items without padding, so compare on the numeric value.
    const itemNumber = rawItemNumber ? String(parseInt(rawItemNumber, 10)) : null;
    if (planText !== null && itemNumber) {
      const uncheckedPattern = new RegExp(`^\\s*-\\s+\\[ \\]\\s+${itemNumber}\\.`, "m");
      const checkedPattern = new RegExp(`^\\s*-\\s+\\[x\\]\\s+${itemNumber}\\.`, "mi");
      if (uncheckedPattern.test(planText)) {
        steps.push(`Tick build-plan item ${itemNumber} in devflow/build-plan.md.`);
      } else if (!checkedPattern.test(planText)) {
        steps.push(
          `Confirm devflow/build-plan.md reflects ${runId} (no item ${itemNumber} found unchecked or checked).`
        );
      }
    }
  }

  const historyPath = path.join(projectRoot, "devflow", "history", "HISTORY.md");
  const historyText = await fs.readFile(historyPath, "utf8").catch(() => null);
  if (historyText === null || !historyText.includes(runId)) {
    steps.push(`Append a row for ${runId} to devflow/history/HISTORY.md.`);
  }

  // The context delete is always last: following the list in order must never
  // remove the source spec before the archive commit has landed.
  const contextDir = path.join(projectRoot, "devflow", "context", runId);
  const contextStats = await fs.lstat(contextDir).catch(() => null);
  if (contextStats && !contextStats.isSymbolicLink()) {
    steps.push(`Delete devflow/context/${runId}/ once the archive is committed.`);
  }

  return steps;
}

function failArchive(
  code: CompletionArchiveErrorCode,
  message: string,
  extra: Partial<ExecuteCompletionArchiveResult> = {}
): ExecuteCompletionArchiveResult {
  return {
    ok: false,
    action: "archive",
    code,
    runId: extra.runId ?? null,
    runType: extra.runType ?? null,
    destinationRelPath: extra.destinationRelPath ?? null,
    written: false,
    dryRun: extra.dryRun ?? false,
    bytes: extra.bytes ?? 0,
    annotation: extra.annotation ?? null,
    message,
    warnings: extra.warnings ?? [],
    remainingSteps: extra.remainingSteps ?? []
  };
}

async function ensureOrdinaryParentDirs(
  projectRoot: string,
  relFilePath: string
): Promise<{ ok: true } | { ok: false; code: CompletionArchiveErrorCode; message: string }> {
  const segments = relFilePath.split("/").slice(0, -1);
  let current = projectRoot;
  for (const segment of segments) {
    current = path.join(current, segment);
    try {
      const stats = await fs.lstat(current);
      if (stats.isSymbolicLink()) {
        return {
          ok: false,
          code: "unsafe_symlink",
          message: `${path.relative(projectRoot, current).replace(/\\/g, "/")} is a symbolic link and cannot be written under.`
        };
      }
      if (!stats.isDirectory()) {
        return {
          ok: false,
          code: "invalid_archive",
          message: `${path.relative(projectRoot, current).replace(/\\/g, "/")} is not a directory.`
        };
      }
    } catch (err) {
      if (getErrCode(err) === "ENOENT") {
        await fs.mkdir(current);
      } else {
        throw err;
      }
    }
  }
  return { ok: true };
}

/**
 * Validate gates, assemble the completion archive, verify it against inputs,
 * and write exclusively (`wx`) unless `dryRun` is enabled.
 */
export async function executeCompletionArchive(
  projectRoot: string,
  options: ExecuteCompletionArchiveOptions = {}
): Promise<ExecuteCompletionArchiveResult> {
  const resolvedRoot = path.resolve(projectRoot);
  const dryRun = options.dryRun ?? false;
  const prepared = await prepareCompletionArchive(resolvedRoot, options);

  if (
    !prepared.ok ||
    !prepared.runId ||
    !prepared.runType ||
    !prepared.destinationRelPath ||
    !prepared.annotation ||
    !prepared.annotationLine
  ) {
    return failArchive(
      prepared.code === "ready" ? "invalid_archive" : prepared.code,
      prepared.message,
      {
        runId: prepared.runId,
        runType: prepared.runType,
        destinationRelPath: prepared.destinationRelPath,
        dryRun
      }
    );
  }

  const { runId, runType, destinationRelPath, annotation, annotationLine } = prepared;
  if (prepared.archiveExists) {
    return failArchive(
      "archive_exists",
      `Archive ${destinationRelPath} already exists. Enter completion recovery instead of overwriting.`,
      { runId, runType, destinationRelPath, dryRun, annotation }
    );
  }

  // 1. Findings ledger check & extraction (scoped directly to runId)
  let findingsSection: string | null = null;
  const findingsRelPath = `devflow/context/${runId}/findings.md`;
  const findingsAbsPath = path.join(resolvedRoot, findingsRelPath);
  try {
    const fStats = await fs.lstat(findingsAbsPath);
    if (fStats.isSymbolicLink()) {
      return failArchive("unsafe_symlink", `${findingsRelPath} is a symbolic link.`, {
        runId, runType, destinationRelPath, dryRun, annotation
      });
    }
    if (!fStats.isFile()) {
      return failArchive("invalid_archive", `${findingsRelPath} is not a regular file.`, {
        runId, runType, destinationRelPath, dryRun, annotation
      });
    }
    const findingsText = await fs.readFile(findingsAbsPath, "utf8");
    const parsedFindings = parseFindings(findingsText);
    if (parsedFindings.blockers.length > 0) {
      const first = parsedFindings.blockers[0];
      return failArchive(
        "finding_blocker",
        `Blocking finding ${first.id} [${first.severity}] (${first.status}): ${first.title}`,
        { runId, runType, destinationRelPath, dryRun, annotation }
      );
    }
    if (parsedFindings.items.length > 0) {
      findingsSection = extractFindingsEntries(findingsText);
    }
  } catch (err) {
    if (getErrCode(err) !== "ENOENT") {
      throw err;
    }
  }

  // 2. Independent review receipt check & extraction
  let independentReviewSection: string | null = null;
  const reviewSummary = await readIndependentReview(resolvedRoot, runId);
  if (reviewSummary.state !== "none") {
    if (reviewSummary.state !== "passed" || reviewSummary.freshness !== "current") {
      return failArchive(
        "review_blocked",
        `Independent review is not passing & current (state=${reviewSummary.state}, freshness=${reviewSummary.freshness}).`,
        { runId, runType, destinationRelPath, dryRun, annotation }
      );
    }
    const reviewAbsPath = path.join(resolvedRoot, "devflow", "context", runId, "review.md");
    const reviewText = await fs.readFile(reviewAbsPath, "utf8");
    independentReviewSection = extractReviewBody(reviewText);
  }

  // 3. Optional try guide file
  let tryGuideSection: string | null = null;
  if (options.tryGuideFile) {
    const tryAbsPath = path.resolve(resolvedRoot, options.tryGuideFile);
    const tryStats = await fs.lstat(tryAbsPath).catch(() => null);
    if (!tryStats || tryStats.isSymbolicLink() || !tryStats.isFile()) {
      return failArchive(
        "invalid_archive",
        `Try guide file "${options.tryGuideFile}" does not exist or is not a regular file.`,
        { runId, runType, destinationRelPath, dryRun, annotation }
      );
    }
    tryGuideSection = await fs.readFile(tryAbsPath, "utf8");
  }

  // 4. Assemble and validate against raw spec inputs
  const specBuffer = await fs.readFile(path.join(resolvedRoot, `devflow/context/${runId}/spec.md`));
  // Re-check here too: the spec may have been edited between prepare and execute.
  // In practice prepare (called at the top) already guarded the same file, and the
  // prefix integrity check below would catch any byte change as `invalid_archive`.
  // This guard exists so that one specific cause reports itself precisely as
  // `mixed_line_endings` instead of a generic integrity failure the user cannot act
  // on. It is defence in depth, not the primary gate, and a deterministic test
  // cannot reach it without an injection hook between prepare and this read.
  const executeEol = inspectSpecEol(specBuffer);
  if (executeEol.mode === "mixed") {
    return failArchive(
      "mixed_line_endings",
      describeMixedEndings(`devflow/context/${runId}/spec.md`, executeEol),
      { runId, runType, destinationRelPath, dryRun, annotation }
    );
  }
  const archiveBuffer = buildCompletionArchiveBuffer({
    specBuffer,
    annotationLine,
    findingsSection,
    independentReviewSection,
    tryGuideSection
  });

  if (
    !archiveBuffer.subarray(0, annotation.specBytes).equals(specBuffer) ||
    !archiveBuffer.subarray(annotation.specBytes, annotation.specBytes + 2).equals(Buffer.from("\n\n", "utf8"))
  ) {
    return failArchive("invalid_archive", "Assembled archive failed spec prefix integrity verification.", {
      runId, runType, destinationRelPath, dryRun, annotation
    });
  }

  if (!dryRun) {
    const dirResult = await ensureOrdinaryParentDirs(resolvedRoot, destinationRelPath);
    if (!dirResult.ok) {
      return failArchive(dirResult.code, dirResult.message, {
        runId, runType, destinationRelPath, dryRun, annotation
      });
    }
    const destAbsPath = path.join(resolvedRoot, destinationRelPath);
    try {
      const fh = await fs.open(destAbsPath, "wx");
      try {
        await fh.writeFile(archiveBuffer);
      } finally {
        await fh.close();
      }
    } catch (err) {
      if (getErrCode(err) === "EEXIST") {
        return failArchive(
          "archive_exists",
          `Archive ${destinationRelPath} already exists. Enter completion recovery instead of overwriting.`,
          { runId, runType, destinationRelPath, dryRun, annotation }
        );
      }
      throw err;
    }
  }

  const remainingSteps = dryRun || !runType ? [] : await collectRemainingSteps(resolvedRoot, runId, runType);

  return {
    ok: true,
    action: "archive",
    code: "archived",
    runId,
    runType,
    destinationRelPath,
    written: !dryRun,
    dryRun,
    bytes: archiveBuffer.length,
    annotation,
    message: dryRun
      ? `Dry run: validated completion archive for ${runId} (${archiveBuffer.length} bytes -> ${destinationRelPath}).`
      : `Wrote completion archive to ${destinationRelPath} (${archiveBuffer.length} bytes).`,
    warnings: prepared.warnings ?? [],
    remainingSteps
  };
}
