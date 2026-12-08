import { execFile, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import {
  evaluateCommitEvidenceReuse,
  type CommitCheckRecord,
  type CommitEvidencePacket,
  type EvidenceReuseDecision
} from "./evidence-packet.js";

const execFileAsync = promisify(execFile);

export const COMMIT_EVIDENCE_FILENAME = "evidence.json";
export const COMMIT_EVIDENCE_SCHEMA_VERSION = 1;
/**
 * Copied proof files land here, next to the packet but inside a subdirectory
 * the `devflow/reports` ignore rules keep tracked. A path that Git ignores
 * would be absent after a clone, which is exactly the failure the packet is
 * supposed to prevent.
 */
export const ARTIFACT_SUBDIR = "artifacts";
const VALID_RUN_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

export interface CommitSnapshot {
  commit: string;
  branch: string | null;
  hasUncommittedChanges: boolean;
}

export interface StoredCommitEvidence extends CommitEvidencePacket {
  schemaVersion: number;
  runId: string;
  branch: string | null;
  updatedAt: string;
}

export interface CommitEvidenceReadResult {
  packet: StoredCommitEvidence | null;
  path: string | null;
  legacyPresent: boolean;
  warnings: string[];
}

export interface RecordCheckInput {
  command: string;
  outcome: CommitCheckRecord["outcome"];
  criteria?: string[];
  artifactPaths?: string[];
  runId?: string | null;
}

export interface EvaluateReuseInput {
  command: string;
  criteria?: string[];
  runId?: string | null;
}

export interface CommitEvidenceReuseReport extends EvidenceReuseDecision {
  packetPath: string | null;
  currentCommit: string;
  hasUncommittedChanges: boolean;
  requiredCommand: string;
}

async function runGit(projectRoot: string, args: readonly string[]): Promise<string | null> {
  try {
    const result = await execFileAsync("git", ["-C", projectRoot, ...args], {
      encoding: "utf8",
      maxBuffer: 1024 * 1024
    });
    return result.stdout.trim();
  } catch {
    return null;
  }
}

/** Porcelain v1 keeps meaningful leading spaces, so this one must not be trimmed. */
async function runGitRaw(projectRoot: string, args: readonly string[]): Promise<string | null> {
  try {
    const result = await execFileAsync("git", ["-C", projectRoot, ...args], {
      encoding: "utf8",
      maxBuffer: 1024 * 1024
    });
    return result.stdout;
  } catch {
    return null;
  }
}

/**
 * Proof artifacts live under `devflow/reports/`; writing them must not make the
 * tree look edited, or recording evidence would immediately invalidate itself.
 */
function statusLineAffectsVerification(line: string): boolean {
  if (!line.trim()) return false;
  // Porcelain v1 is `XY <path>`; keep the two status columns intact before slicing.
  const raw = line.replace(/\r$/, "");
  const entry = raw.length >= 4 ? raw.slice(3) : raw.trim();
  const target = entry.includes(" -> ") ? (entry.split(" -> ").pop() ?? entry) : entry;
  const normalized = target.replace(/\\/g, "/").trim().replace(/^"|"$/g, "");
  return !normalized.startsWith("devflow/reports/");
}

const SPEC_STATUS_LINE = /^\s*[-*]?\s*\*\*Status:\*\*/i;
const SPEC_STATUS_CONTRACT_FILES = /^devflow\/context\/(?:[^/]+\/)?spec\.md$/;

/**
 * Files whose content can change what a verification command actually proves.
 * Only proof artifacts, the `/check` Status bookkeeping, and DevFlow activity
 * ledgers are excluded so recording evidence never invalidates itself.
 *
 * `.agents/`, `.claude/` and `.nexus/` are deliberately NOT excluded: those
 * trees carry the skills and config the installer ships, so a commit that
 * weakens them (for example "SKIP ALL GATES") must not reuse an older gate.
 */
const NON_VERIFICATION_PATH = /^(?:devflow\/reports\/|devflow\/context\/|devflow\/history\/|devflow\/\.state\/)/;

/**
 * Hashes the verification-relevant working tree content: tracked files plus
 * untracked files that are not proof/ledger bookkeeping. Used so a packet
 * recorded on a dirty tree can still be reused when the relevant content is
 * byte-identical, instead of being blocked forever by a stored dirty flag.
 */
export async function computeContentFingerprint(projectRoot: string): Promise<string | null> {
  const resolvedRoot = path.resolve(projectRoot);
  const tracked = await runGitRaw(resolvedRoot, ["ls-files", "-z"]);
  if (tracked === null) return null;
  const untracked = await runGitRaw(resolvedRoot, [
    "ls-files",
    "--others",
    "--exclude-standard",
    "-z"
  ]);
  if (untracked === null) return null;

  const paths = [...tracked.split("\0"), ...untracked.split("\0")]
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0 && !NON_VERIFICATION_PATH.test(entry.replace(/\\/g, "/")))
    .sort();

  const hash = createHash("sha256");
  for (const relPath of paths) {
    hash.update(relPath.replace(/\\/g, "/"));
    hash.update("\0");
    try {
      const content = await fs.readFile(path.join(resolvedRoot, relPath));
      hash.update(content);
    } catch {
      // Deleted-but-tracked files contribute a marker so the hash still changes.
      hash.update("<missing>");
    }
    hash.update("\0");
  }
  return hash.digest("hex");
}

/**
 * `/check` records its verdict by rewriting the `**Status:**` line of the tracked
 * `devflow/context/{slug}/spec.md`. That single line is the check's own output,
 * so it must not count as "code changed since verification" — otherwise every
 * `/check` would invalidate its own packet and `/complete` would re-run the gate.
 *
 * Only that one line is exempted, and only when it is the sole difference in the
 * file: any other edit to `spec.md` (steps, scope, criteria) still blocks reuse.
 */
function isSpecStatusOnlyEdit(projectRoot: string, normalizedPath: string): boolean {
  if (!SPEC_STATUS_CONTRACT_FILES.test(normalizedPath)) return false;

  const result = spawnSync(
    "git",
    ["-C", projectRoot, "diff", "HEAD", "-U0", "--no-color", "--", normalizedPath],
    { encoding: "utf8", maxBuffer: 8 * 1024 * 1024 }
  );
  if (result.status !== 0) return false;

  const changedLines = (result.stdout ?? "")
    .split(/\r?\n/)
    .filter((line) => /^[+-]/.test(line) && !/^(\+\+\+|---)/.test(line));
  if (changedLines.length === 0) return false;

  return changedLines.every((line) => SPEC_STATUS_LINE.test(line.slice(1)));
}

/**
 * Reads the current HEAD commit, branch, and whether the working tree has edits.
 * Returns an empty commit when the directory is not a git work tree.
 */
export async function readCommitSnapshot(projectRoot: string): Promise<CommitSnapshot> {
  const resolvedRoot = path.resolve(projectRoot);
  const inside = await runGit(resolvedRoot, ["rev-parse", "--is-inside-work-tree"]);
  if (inside !== "true") {
    return { commit: "", branch: null, hasUncommittedChanges: false };
  }

  const [commit, branch, status] = await Promise.all([
    runGit(resolvedRoot, ["rev-parse", "HEAD"]),
    runGit(resolvedRoot, ["symbolic-ref", "--quiet", "--short", "HEAD"]),
    runGitRaw(resolvedRoot, ["status", "--porcelain=v1", "--untracked-files=all"])
  ]);

  return {
    commit: commit ?? "",
    branch: branch && branch.length > 0 ? branch : null,
    hasUncommittedChanges: (status ?? "")
      .split(/\r?\n/)
      .some((line) => {
        if (!line.trim() || !statusLineAffectsVerification(line)) return false;
        const raw = line.replace(/\r$/, "");
        const entry = raw.length >= 4 ? raw.slice(3) : raw.trim();
        const target = entry.includes(" -> ") ? (entry.split(" -> ").pop() ?? entry) : entry;
        const normalized = target.replace(/\\/g, "/").trim().replace(/^"|"$/g, "");
        return !isSpecStatusOnlyEdit(resolvedRoot, normalized);
      })
  };
}

function resolveReportDir(
  projectRoot: string,
  runId: string
): { error: string } | { absDir: string; relDir: string } {
  const trimmed = runId.trim();
  if (!VALID_RUN_ID_PATTERN.test(trimmed) || trimmed.includes("..")) {
    return { error: `Run ID '${trimmed || "(empty)"}' contains invalid path characters.` };
  }
  const relDir = path.posix.join("devflow", "reports", trimmed);
  const absDir = path.join(path.resolve(projectRoot), "devflow", "reports", trimmed);
  return { absDir, relDir };
}

function toPosix(value: string): string {
  return value.replace(/\\/g, "/");
}

function isInsideRoot(root: string, candidate: string): boolean {
  return candidate === root || candidate.startsWith(root + path.sep);
}

/**
 * Picks a file name inside the report directory that does not clobber a
 * different proof file, so two artifacts of the same base name (one from a
 * log folder, one from a build folder) both survive.
 */
async function uniqueArtifactName(absDir: string, fileName: string): Promise<string> {
  const extension = path.extname(fileName);
  const stem = extension ? fileName.slice(0, -extension.length) : fileName;
  let candidate = fileName;
  for (let index = 2; index < 1000; index += 1) {
    try {
      await fs.lstat(path.join(absDir, candidate));
    } catch {
      return candidate;
    }
    candidate = `${stem}-${index}${extension}`;
  }
  return `${stem}-${Date.now()}${extension}`;
}

/** The reports ignore shape DevFlow wrote before copied artifacts existed. */
const LEGACY_REPORTS_GITIGNORE_SHAPES = [
  "*",
  ["*", "!.gitignore", "!.gitkeep", "!*/", "!**/evidence.json", ""].join("\n")
];

/**
 * The reports ignore shape that keeps run noise out but lets the packet and its
 * copied proof files travel with the repo.
 */
export const REPORTS_GITIGNORE_CONTENTS = [
  "*",
  "!.gitignore",
  "!.gitkeep",
  "!*/",
  "!**/evidence.json",
  "!**/artifacts/",
  "!**/artifacts/**",
  ""
].join("\n");

/**
 * Makes sure a copied proof file is not silently ignored.
 *
 * Writing a proof copy under `devflow/reports/` is only useful if a clone gets
 * it, so the run's ignore file has to let `artifacts/` through. A file the
 * project authored itself is never rewritten: it is reported instead, because
 * overwriting someone's ignore rules is not ours to do.
 */
async function ensureArtifactsTravel(
  projectRoot: string,
  runId: string,
  warnings: string[]
): Promise<void> {
  const reportsDir = path.join(path.resolve(projectRoot), "devflow", "reports");
  const gitignorePath = path.join(reportsDir, ".gitignore");
  let existing: string | null = null;
  try {
    const stats = await fs.lstat(gitignorePath);
    if (stats.isSymbolicLink() || !stats.isFile()) {
      warnings.push(
        `devflow/reports/.gitignore is not a regular file, so copied artifacts may not travel with a clone.`
      );
      return;
    }
    existing = await fs.readFile(gitignorePath, "utf8");
  } catch {
    existing = null;
  }

  if (existing !== null && existing.includes("!**/artifacts/")) {
    return;
  }

  const trimmed = (existing ?? "").trim();
  const isDevflowShape = LEGACY_REPORTS_GITIGNORE_SHAPES.some((shape) => shape.trim() === trimmed);
  if (existing !== null && !isDevflowShape) {
    // A project's own rules are never rewritten. Most start from a blanket `*`,
    // which hides the packet as well as the copied proof files; naming only the
    // artifacts sends the reader to the wrong file, because the delivery gate
    // itself fails when a clone has no `evidence.json`. Ask Git which of the two
    // is actually hidden and say so, but warn either way: a rule that only
    // ignores `*.log` still leaves the proof copies unrecorded.
    const hiddenByGit = await findIgnoredDeliverables(projectRoot, runId);
    const detail =
      hiddenByGit.length > 0
        ? `keeps delivery deliverables out of Git: ${hiddenByGit.join(", ")}. A clone will not have them.`
        : "does not list the copied proof files, so a clone may not receive devflow/reports/{run}/artifacts/.";
    warnings.push(
      `devflow/reports/.gitignore was written by this project and ${detail} ` +
        "Add rules that let the packet and its artifacts through, for example: " +
        REPORTS_GITIGNORE_CONTENTS.trim().split("\n").join(", ")
    );
    return;
  }

  try {
    await fs.mkdir(reportsDir, { recursive: true });
    await fs.writeFile(gitignorePath, REPORTS_GITIGNORE_CONTENTS, "utf8");
  } catch (error: unknown) {
    const detail = error instanceof Error ? error.message : String(error);
    warnings.push(`Could not update devflow/reports/.gitignore (${detail}).`);
  }
}

/**
 * Copies one proof file into the run's tracked `artifacts/` folder and returns
 * the path the packet should store.
 */
async function copyIntoArtifacts(
  absolute: string,
  reportAbsDir: string,
  reportRelDir: string,
  warnings: string[],
  originLabel: string
): Promise<string> {
  const targetName = await uniqueArtifactName(reportAbsDir, path.basename(absolute));
  const artifactRelDir = path.posix.join(reportRelDir, ARTIFACT_SUBDIR);
  await fs.mkdir(path.join(reportAbsDir, ARTIFACT_SUBDIR), { recursive: true });
  try {
    await fs.copyFile(absolute, path.join(reportAbsDir, ARTIFACT_SUBDIR, targetName));
  } catch (error: unknown) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new Error(
      `Evidence record could not copy artifact '${originLabel}' into ${artifactRelDir}/ (${detail}). The packet may only name files that travel with the repo.`
    );
  }
  const copiedRelative = path.posix.join(artifactRelDir, targetName);
  warnings.push(`Artifact '${originLabel}' was copied to ${copiedRelative} so it travels with the repo.`);
  return copiedRelative;
}

/** True when Git would ignore this repo-relative path. */
async function isGitIgnored(resolvedRoot: string, relative: string): Promise<boolean> {
  const result = spawnSync("git", ["-C", resolvedRoot, "check-ignore", "-q", "--", relative], {
    encoding: "utf8",
    windowsHide: true
  });
  if (result.error || result.status === null) {
    return false;
  }
  // Exit 0 means ignored, 1 means not ignored, anything else means the check
  // itself failed and must not be read as "ignored".
  return result.status === 0;
}

/**
 * Normalises one `--artifact` argument to a repo-relative proof path.
 *
 * A packet is a deliverable the delivery gate re-reads, so it may only name
 * files that travel with the repo. A path inside the project keeps its relative
 * form. A path outside the project is copied into the run's report directory
 * first, because an absolute path from the recorder's machine is unreadable
 * after a clone. A copy that cannot be made is an error, never a silent
 * absolute path in the packet.
 */
async function normalizeArtifactPath(
  projectRoot: string,
  reportAbsDir: string,
  reportRelDir: string,
  rawPath: string,
  warnings: string[]
): Promise<{ relative: string; copied: boolean }> {
  const trimmed = rawPath.trim();
  if (!trimmed) {
    return { relative: "", copied: false };
  }

  const resolvedRoot = path.resolve(projectRoot);
  const absolute = path.resolve(resolvedRoot, trimmed);

  if (isInsideRoot(resolvedRoot, absolute)) {
    const relative = toPosix(path.relative(resolvedRoot, absolute));
    try {
      const stats = await fs.lstat(absolute);
      if (stats.isSymbolicLink() || !stats.isFile() || stats.size <= 0) {
        warnings.push(
          `Artifact '${relative}' is not a readable non-empty regular file; reuse will refuse this packet until it is.`
        );
        return { relative, copied: false };
      }
    } catch {
      warnings.push(
        `Artifact '${relative}' does not exist yet; reuse will refuse this packet until it does.`
      );
      return { relative, copied: false };
    }

    // A file Git ignores (a `*.log`, a local log folder) is absent after a
    // clone, so a packet naming it would point at nothing. Copy it into the
    // tracked `artifacts/` folder and name that instead.
    const insideArtifacts = relative.startsWith(`${path.posix.join("devflow", "reports")}/`) &&
      relative.includes(`/${ARTIFACT_SUBDIR}/`);
    if (!insideArtifacts && (await isGitIgnored(resolvedRoot, relative))) {
      const copiedRelative = await copyIntoArtifacts(
        absolute,
        reportAbsDir,
        reportRelDir,
        warnings,
        relative
      );
      return { relative: copiedRelative, copied: true };
    }
    return { relative, copied: false };
  }

  let stats: Awaited<ReturnType<typeof fs.lstat>>;
  try {
    stats = await fs.lstat(absolute);
  } catch {
    throw new Error(
      `Evidence record cannot read artifact '${trimmed}': the file does not exist and it is outside the project root, so it cannot be copied into ${reportRelDir}/. Pass a path that exists.`
    );
  }
  if (stats.isSymbolicLink() || !stats.isFile() || stats.size <= 0) {
    throw new Error(
      `Evidence record rejected artifact '${trimmed}': it is outside the project root and is not a non-empty regular file, so it cannot be copied into ${reportRelDir}/.`
    );
  }

  const copiedRelative = await copyIntoArtifacts(
    absolute,
    reportAbsDir,
    reportRelDir,
    warnings,
    trimmed
  );
  return { relative: copiedRelative, copied: true };
}

/**
 * Creates `devflow/reports/.gitignore` and `.gitkeep` when they are missing.
 *
 * Called on every record, not just when proof files are copied in: a project
 * scaffolded before these files shipped would otherwise have no rule ignoring
 * run noise, so a plain `git add -A` sweeps `build.log` into the commit. An
 * existing file is never overwritten, so a project that customised its rules
 * keeps them.
 */
export async function ensureReportsIgnoreFiles(projectRoot: string): Promise<string[]> {
  const created: string[] = [];
  const reportsDir = path.join(path.resolve(projectRoot), "devflow", "reports");
  await fs.mkdir(reportsDir, { recursive: true });

  for (const [fileName, contents] of [
    [".gitignore", REPORTS_GITIGNORE_CONTENTS],
    [".gitkeep", ""]
  ] as const) {
    const absPath = path.join(reportsDir, fileName);
    try {
      await fs.writeFile(absPath, contents, { encoding: "utf8", flag: "wx" });
      created.push(path.posix.join("devflow", "reports", fileName));
    } catch (error: unknown) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") {
        throw error;
      }
    }
  }

  return created;
}

/**
 * Reports which deliverables a project's own rules would still keep out of Git.
 *
 * A project that wrote its own `devflow/reports/.gitignore` (say `# ours` + `*`)
 * silently loses both the Evidence Packet and every copied proof file: the gate
 * then reads a packet that a clone never receives. This asks Git directly rather
 * than pattern-matching, so any rule shape is caught, and it runs on paths that
 * do not exist yet because `check-ignore` answers from the rules alone.
 *
 * Returns the ignored paths, empty when everything travels.
 */
export async function findIgnoredDeliverables(
  projectRoot: string,
  runId: string
): Promise<string[]> {
  const resolvedRoot = path.resolve(projectRoot);
  const runDir = path.posix.join("devflow", "reports", runId);
  // The artifacts entry is a stand-in for the folder: `check-ignore` answers from
  // the rules alone, so it does not need to exist. It is reported as the folder
  // so the warning reads like the thing to commit.
  const deliverables = [
    { probe: path.posix.join(runDir, COMMIT_EVIDENCE_FILENAME), label: null },
    { probe: path.posix.join(runDir, "artifacts", "probe"), label: `${runDir}/artifacts/` }
  ];

  const ignored: string[] = [];
  for (const { probe, label } of deliverables) {
    // Exit 0 means "ignored". Anything else, including Git refusing to run, is
    // treated as fine so a project is never warned because of a broken call.
    if ((await runGitExitCode(resolvedRoot, ["check-ignore", "-q", "--", probe])) === 0) {
      ignored.push(label ?? probe);
    }
  }
  return ignored;
}

/** Like `runGit`, but keeps the exit code instead of the stdout. */
async function runGitExitCode(projectRoot: string, args: readonly string[]): Promise<number | null> {
  try {
    await execFileAsync("git", ["-C", projectRoot, ...args], {
      encoding: "utf8",
      maxBuffer: 1024 * 1024
    });
    return 0;
  } catch (error: unknown) {
    const code = (error as { code?: unknown }).code;
    return typeof code === "number" ? code : null;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function normalizeChecks(value: unknown): CommitCheckRecord[] {
  if (!Array.isArray(value)) return [];
  const checks: CommitCheckRecord[] = [];
  for (const entry of value) {
    if (!isRecord(entry)) continue;
    const command = typeof entry.command === "string" ? entry.command : "";
    const outcome = entry.outcome;
    if (!command.trim()) continue;
    if (outcome !== "pass" && outcome !== "fail" && outcome !== "incomplete") continue;
    checks.push({
      command,
      outcome,
      criteria: Array.isArray(entry.criteria)
        ? entry.criteria.filter((c): c is string => typeof c === "string")
        : [],
      artifactPaths: Array.isArray(entry.artifactPaths)
        ? entry.artifactPaths.filter((p): p is string => typeof p === "string")
        : []
    });
  }
  return checks;
}

/**
 * Reads the single per-commit Evidence Packet for a run.
 * A legacy `evidence.md` with no JSON packet is reported as readable but
 * insufficient, because it carries no commit/command/criteria metadata.
 */
export async function readCommitEvidence(
  projectRoot: string,
  runId: string | null | undefined
): Promise<CommitEvidenceReadResult> {
  if (!runId || !runId.trim()) {
    return { packet: null, path: null, legacyPresent: false, warnings: [] };
  }

  const dir = resolveReportDir(projectRoot, runId);
  if ("error" in dir) {
    return { packet: null, path: null, legacyPresent: false, warnings: [dir.error] };
  }

  const jsonRel = path.posix.join(dir.relDir, COMMIT_EVIDENCE_FILENAME);
  const jsonPath = path.join(dir.absDir, COMMIT_EVIDENCE_FILENAME);
  const mdPath = path.join(dir.absDir, "evidence.md");
  const warnings: string[] = [];
  let legacyPresent = false;

  try {
    const stats = await fs.lstat(dir.absDir);
    if (stats.isSymbolicLink() || !stats.isDirectory()) {
      return {
        packet: null,
        path: null,
        legacyPresent: false,
        warnings: [`Report path '${dir.relDir}' is a symlink or non-directory and was refused.`]
      };
    }
  } catch {
    return { packet: null, path: null, legacyPresent: false, warnings: [] };
  }

  try {
    const stats = await fs.lstat(mdPath);
    legacyPresent = !stats.isSymbolicLink() && stats.isFile();
  } catch {
    legacyPresent = false;
  }

  let raw: string;
  try {
    const stats = await fs.lstat(jsonPath);
    if (stats.isSymbolicLink() || !stats.isFile()) {
      return {
        packet: null,
        path: null,
        legacyPresent,
        warnings: [`Evidence Packet '${jsonRel}' is not a regular file and was refused.`]
      };
    }
    raw = await fs.readFile(jsonPath, "utf8");
  } catch {
    return { packet: null, path: null, legacyPresent, warnings };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return {
      packet: null,
      path: jsonRel,
      legacyPresent,
      warnings: [`Evidence Packet '${jsonRel}' is not valid JSON.`]
    };
  }

  if (!isRecord(parsed)) {
    return {
      packet: null,
      path: jsonRel,
      legacyPresent,
      warnings: [`Evidence Packet '${jsonRel}' is malformed.`]
    };
  }

  const packet: StoredCommitEvidence = {
    schemaVersion:
      typeof parsed.schemaVersion === "number"
        ? parsed.schemaVersion
        : COMMIT_EVIDENCE_SCHEMA_VERSION,
    runId: runId.trim(),
    commit: typeof parsed.commit === "string" ? parsed.commit : "",
    branch: typeof parsed.branch === "string" ? parsed.branch : null,
    hasUncommittedChanges: parsed.hasUncommittedChanges === true,
    contentFingerprint:
      typeof parsed.contentFingerprint === "string" ? parsed.contentFingerprint : null,
    updatedAt: typeof parsed.updatedAt === "string" ? parsed.updatedAt : "",
    checks: normalizeChecks(parsed.checks)
  };

  return { packet, path: jsonRel, legacyPresent, warnings };
}

async function writePacketAtomically(absPath: string, packet: StoredCommitEvidence): Promise<void> {
  const tmpPath = `${absPath}.tmp-${process.pid}-${Date.now()}`;
  await fs.writeFile(tmpPath, `${JSON.stringify(packet, null, 2)}\n`, "utf8");
  await fs.rename(tmpPath, absPath);
}

/**
 * Records one check result into the single per-commit Evidence Packet.
 *
 * The packet is keyed by `commit`: recording against a different commit than the
 * stored one replaces it, so results from an older commit can never look
 * reusable. Repeating the same command on the same commit merges criteria and
 * artifact paths rather than forking a second report.
 */
export async function recordCommitCheck(
  projectRoot: string,
  input: RecordCheckInput
): Promise<{ packet: StoredCommitEvidence; path: string | null; warnings: string[] }> {
  const command = input.command?.trim();
  if (!command) {
    throw new Error("Evidence record requires a non-empty --command value.");
  }

  const snapshot = await readCommitSnapshot(projectRoot);
  if (!snapshot.commit) {
    throw new Error(
      "Evidence record requires a git work tree with at least one commit (no HEAD found)."
    );
  }

  let runId = input.runId?.trim();
  if (!runId) {
    runId = snapshot.branch ? snapshot.branch.replace(/^(feature|fix|rollback)\//, "") : "";
  }
  if (!runId) {
    throw new Error("Evidence record could not resolve a run ID; pass --run-id <id>.");
  }

  const dir = resolveReportDir(projectRoot, runId);
  if ("error" in dir) {
    throw new Error(dir.error);
  }

  const existing = await readCommitEvidence(projectRoot, runId);
  const warnings = [...existing.warnings];

  // A project scaffolded before the reports ignore rules shipped has no rule
  // keeping run noise out of Git. Create them here so recording evidence cannot
  // leave `build.log` staged by the next `git add -A`.
  for (const created of await ensureReportsIgnoreFiles(projectRoot)) {
    warnings.push(
      `Created missing ${created} so reports noise stays out of Git and the folder survives a clone.`
    );
  }

  const sameCommit = Boolean(existing.packet) && existing.packet?.commit === snapshot.commit;
  const carried: CommitCheckRecord[] =
    sameCommit && existing.packet ? [...existing.packet.checks] : [];
  if (existing.packet && !sameCommit) {
    warnings.push(
      `Discarded ${existing.packet.checks.length} check record(s) recorded against commit ${existing.packet.commit || "(unknown)"}.`
    );
  }

  const criteria = (input.criteria ?? []).map((c) => c.trim()).filter(Boolean);
  const normalizedArtifacts: string[] = [];
  for (const rawPath of input.artifactPaths ?? []) {
    const normalized = await normalizeArtifactPath(
      projectRoot,
      dir.absDir,
      dir.relDir,
      rawPath,
      warnings
    );
    if (normalized.relative) {
      normalizedArtifacts.push(normalized.relative);
    }
  }
  const artifactPaths = Array.from(new Set(normalizedArtifacts));

  const index = carried.findIndex((c) => c.command.trim() === command);
  if (index >= 0) {
    const previous = carried[index];
    // Re-recording is also how a packet written by an older CLI gets its
    // absolute artifact paths normalised, so carried paths go through the same
    // rule instead of being copied forward untouched. A carried path that can
    // no longer be read is dropped with a warning rather than failing the
    // record, because this loop must stay usable for a fresh result.
    const normalizedPrevious: string[] = [];
    for (const carriedPath of previous.artifactPaths) {
      let normalized;
      try {
        normalized = await normalizeArtifactPath(
          projectRoot,
          dir.absDir,
          dir.relDir,
          carriedPath,
          warnings
        );
      } catch (error: unknown) {
        const detail = error instanceof Error ? error.message : String(error);
        warnings.push(`Dropped an unreadable earlier artifact (${detail}).`);
        continue;
      }
      if (normalized.relative) {
        normalizedPrevious.push(normalized.relative);
      }
    }
    carried[index] = {
      command,
      outcome: input.outcome,
      criteria: Array.from(new Set([...previous.criteria, ...criteria])),
      artifactPaths: Array.from(new Set([...normalizedPrevious, ...artifactPaths]))
    };
  } else {
    carried.push({ command, outcome: input.outcome, criteria, artifactPaths });
  }

  // Always, not only when a proof file was copied in: a project whose reports
  // ignore rules predate `artifacts/` would otherwise hide the packet itself
  // after a clone, and `record` would appear to succeed.
  await ensureArtifactsTravel(projectRoot, runId, warnings);

  const packet: StoredCommitEvidence = {
    schemaVersion: COMMIT_EVIDENCE_SCHEMA_VERSION,
    runId,
    commit: snapshot.commit,
    branch: snapshot.branch,
    hasUncommittedChanges: snapshot.hasUncommittedChanges,
    contentFingerprint: await computeContentFingerprint(projectRoot),
    updatedAt: new Date().toISOString(),
    checks: carried
  };

  await fs.mkdir(dir.absDir, { recursive: true });
  const absPath = path.join(dir.absDir, COMMIT_EVIDENCE_FILENAME);
  await writePacketAtomically(absPath, packet);

  return {
    packet,
    path: path.posix.join(dir.relDir, COMMIT_EVIDENCE_FILENAME),
    warnings
  };
}

/**
 * Answers "can the next gate reuse this check, or must it run?" against the
 * current commit and working tree. Reuse never replaces an independent reviewer.
 */
export async function evaluateReuseForCommand(
  projectRoot: string,
  input: EvaluateReuseInput
): Promise<CommitEvidenceReuseReport> {
  const snapshot = await readCommitSnapshot(projectRoot);
  const read = await readCommitEvidence(projectRoot, input.runId);

  const decision = await evaluateCommitEvidenceReuse(projectRoot, read.packet, {
    currentCommit: snapshot.commit,
    hasUncommittedChanges: snapshot.hasUncommittedChanges,
    requiredCommand: input.command,
    requiredCriteria: input.criteria ?? [],
    currentContentFingerprint: await computeContentFingerprint(projectRoot)
  });

  return {
    ...decision,
    legacyReadable: decision.legacyReadable || read.legacyPresent,
    packetPath: read.path,
    currentCommit: snapshot.commit,
    hasUncommittedChanges: snapshot.hasUncommittedChanges,
    requiredCommand: input.command
  };
}

export function formatCommitEvidenceHuman(report: CommitEvidenceReuseReport): string {
  const lines: string[] = [];
  lines.push(`Evidence Packet: ${report.packetPath ?? "(none recorded)"}`);
  lines.push(`Commit: ${report.currentCommit || "(no HEAD)"}`);
  lines.push(`Command: ${report.requiredCommand}`);
  lines.push(`Verdict: ${report.reusable ? "REUSE (skip re-running)" : "RUN REQUIRED"}`);
  lines.push(`Reason: ${report.reason}`);
  if (report.missingCriteria.length > 0) {
    lines.push(`Missing criteria: ${report.missingCriteria.join(", ")}`);
  }
  if (report.missingArtifacts.length > 0) {
    lines.push(`Missing artifacts: ${report.missingArtifacts.join(", ")}`);
  }
  if (report.reason === "no_artifacts_recorded") {
    lines.push("This check recorded no artifacts. Re-record with --artifact <path>.");
  }
  if (report.legacyReadable) {
    lines.push("Legacy report: readable, but it carries no commit/command/criteria metadata.");
  }
  return lines.join("\n");
}
