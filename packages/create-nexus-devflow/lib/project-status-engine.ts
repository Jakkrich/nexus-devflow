import fs from "node:fs/promises";
import path from "node:path";

import { listActiveRunContexts, listWorktreeRunContexts, resolveActiveContextPaths } from "./branch-context.js";
import type { ActiveRunSummary, WorktreeRunSummary } from "./branch-context.js";
import { readCurrentWork } from "./current-work.js";
import type {
  CurrentWorkSummary,
  CurrentWorkType
} from "./current-work.js";
import { readFindings } from "./findings.js";
import type {
  Finding,
  FindingsSummary,
  FindingStatus
} from "./findings.js";
import {
  readGitStatus,
  unavailableGitStatusSummary,
  type GitStatusSummary
} from "./git-status.js";
import { readProjectMetadata } from "./project-metadata.js";
import type { ProjectAdapter } from "./project-metadata.js";

import { readIdeas } from "./ideas.js";
import type { IdeasSummary } from "./ideas.js";
import { readProjectConfig } from "./project-config.js";
import type {
  ProjectConfig,
  ProjectConfigState,
  QualityGatePolicy
} from "./project-config.js";
import { readAllRunStates } from "./run-state.js";
import type { RunStateSummary } from "./run-state.js";
import { readIndependentReview } from "./review.js";
import type {
  IndependentReviewSummary,
  ReviewCheckResult,
  ReviewFreshness,
  ReviewState
} from "./review.js";

export type CompletionState = "blocked" | "idle" | "needs_verification" | "ready";

export interface StatusWarning {
  code: string;
  message: string;
}

export interface StatusConfiguration {
  path: string;
  state: ProjectConfigState;
  values: ProjectConfig;
}

export type StatusActivity = Omit<RunStateSummary, "warnings">;

export interface StatusCurrentWork {
  state: CurrentWorkSummary["state"];
  type: CurrentWorkType | null;
  title: string | null;
  status: string | null;
  runId: string | null;
  completed: number;
  remaining: number;
  total: number;
  nextStep: { title: string } | null;
}

export interface StatusFindings {
  total: number;
  byStatus: Record<FindingStatus, number>;
  active: Array<Pick<Finding, "id" | "severity" | "status" | "title">>;
  blockers: Array<Pick<Finding, "id" | "severity" | "status" | "title">>;
}

export interface StatusReview {
  state: ReviewState;
  freshness: ReviewFreshness;
  verdict: "changes-requested" | "passed" | null;
  checkResult: ReviewCheckResult | null;
  targetCommit: string | null;
  requestedReviewer: string | null;
  requestedModel: string | null;
  requestedExecution: string | null;
  reviewerAdapter: string | null;
  reviewerModel: string | null;
  actualExecution: string | null;
  warnings: StatusWarning[];
}

export interface StatusActiveRun extends ActiveRunSummary {
  review: StatusReview;
}

export interface StatusNextAction {
  command: string | null;
  reason: string;
}

export interface StatusCompletion {
  state: CompletionState;
  blockers: string[];
}

export interface HumanStatusOptions {
  color?: boolean;
}

export interface TextStyle {
  bold: (value: string) => string;
  brightCyan: (value: string) => string;
  cyan: (value: string) => string;
  dim: (value: string) => string;
  green: (value: string) => string;
  red: (value: string) => string;
  yellow: (value: string) => string;
}

export interface ProjectStatus {
  schemaVersion: number;
  health: "ok" | "warning";
  project: {
    name: string;
    root: string;
  };
  devflow: {
    version: string | null;
    adapters: ProjectAdapter[];
  };
  configuration: StatusConfiguration;
  activity: StatusActivity;
  currentWork: StatusCurrentWork;
  activeRuns: StatusActiveRun[];
  worktreeRuns?: WorktreeRunSummary[];
  findings: StatusFindings;
  review: StatusReview;
  ideas: IdeasSummary;
  git: GitStatusSummary;
  completion: StatusCompletion;
  nextAction: StatusNextAction;
  warnings: StatusWarning[];
}

export interface WorkEvidence {
  verification: "verified" | "failed" | "incomplete" | "missing";
  recordFaults: Array<{ blocker: string; path: string }>;
}

/**
 * True when the repository already produced a run artifact: an archived run
 * under `devflow/history/*` or a recorded Evidence Packet under
 * `devflow/reports/*`. Such a repo has clearly been worked in, so telling the
 * user to run `/onboard` first would contradict the archive sitting beside it.
 */
async function hasRunArtifacts(projectRoot: string): Promise<boolean> {
  const resolvedRoot = path.resolve(projectRoot);

  const hasHistoryEntry = async (): Promise<boolean> => {
    const historyRoot = path.join(resolvedRoot, "devflow", "history");
    let groups;
    try {
      groups = await fs.readdir(historyRoot, { withFileTypes: true });
    } catch {
      return false;
    }
    for (const group of groups) {
      // The empty `features/`, `fixes/` and `rollbacks/` groups always exist, so
      // only a real entry inside one counts as completed work.
      if (!group.isDirectory() || group.isSymbolicLink()) continue;
      if (group.name.toLowerCase() === "archive") continue;
      try {
        const entries = await fs.readdir(path.join(historyRoot, group.name), {
          withFileTypes: true
        });
        const archived = entries.some(
          (entry) =>
            !entry.isSymbolicLink() &&
            (entry.isDirectory() ||
              (entry.isFile() &&
                entry.name.endsWith(".md") &&
                !/^(readme|history)\.md$/i.test(entry.name)))
        );
        if (archived) return true;
      } catch {
        // An unreadable group cannot prove anything.
      }
    }
    return false;
  };

  const hasEvidencePacket = async (): Promise<boolean> => {
    const reportsDir = path.join(resolvedRoot, "devflow", "reports");
    let runs;
    try {
      runs = await fs.readdir(reportsDir, { withFileTypes: true });
    } catch {
      return false;
    }
    for (const run of runs) {
      if (!run.isDirectory() || run.isSymbolicLink()) continue;
      try {
        const stats = await fs.lstat(path.join(reportsDir, run.name, "evidence.json"));
        if (stats.isFile() && !stats.isSymbolicLink()) return true;
      } catch {
        // A run directory with no packet is not proof of completed work.
      }
    }
    return false;
  };

  const [history, packet] = await Promise.all([hasHistoryEntry(), hasEvidencePacket()]);
  return history || packet;
}

export interface ProjectStatusEngineOptions {
  readGitStatus?: (projectRoot: string) => Promise<GitStatusSummary>;
  /**
   * Bypass the 2s git-status cache. A delivery gate decides whether the work is
   * safe to hand off, so it must read the tree as it is right now, not as it was
   * when some earlier command happened to look.
   */
  freshGitStatus?: boolean;
}

export class ProjectStatusEngine {
  private readonly gitStatusReader: (projectRoot: string) => Promise<GitStatusSummary>;

  constructor(
    private projectRoot: string = process.cwd(),
    options: ProjectStatusEngineOptions = {}
  ) {
    this.gitStatusReader =
      options.readGitStatus ||
      (options.freshGitStatus
        ? (root: string) => readGitStatus(root, { forceFresh: true })
        : readGitStatus);
  }

  async getStatus(): Promise<ProjectStatus> {
    const startPath = this.projectRoot;
  const metadata = await readProjectMetadata(startPath);
  const gitWarnings: StatusWarning[] = [];
  const readSafeGit = async (): Promise<GitStatusSummary> => {
    try {
      return await this.gitStatusReader(metadata.project.root);
    } catch (error: unknown) {
      const detail = error instanceof Error ? error.message : String(error);
      gitWarnings.push({
        code: "git_status_unavailable",
        message: `Git status unavailable (${detail}).`
      });
      return unavailableGitStatusSummary();
    }
  };
  const [contextPaths, config, currentWork, activeRuns, worktreeRuns, findings, git, ideas, runStateCollection] = await Promise.all([
    resolveActiveContextPaths(metadata.project.root),
    readProjectConfig(metadata.project.root),
    readCurrentWork(metadata.project.root),
    listActiveRunContexts(metadata.project.root),
    listWorktreeRunContexts(metadata.project.root).catch(() => []),
    readFindings(metadata.project.root),
    readSafeGit(),
    readIdeas(metadata.project.root),
    readAllRunStates(metadata.project.root)
  ]);

  const primaryRunId = currentWork.runId || (activeRuns.length === 1 ? activeRuns[0]?.runId : undefined);
  const runState =
    (primaryRunId
      ? runStateCollection.runs.find((entry) => entry.runId === primaryRunId)
      : undefined) || runStateCollection.primary;
  const [review, activeRunReviews] = await Promise.all([
    readIndependentReview(metadata.project.root, primaryRunId || undefined),
    Promise.all(activeRuns.map((run) => readIndependentReview(metadata.project.root, run.runId)))
  ]);
  const statusReview = formatReview(review);
  const statusActiveRuns = activeRuns.map((run, index) => ({
    ...run,
    review: formatReview(activeRunReviews[index] || review)
  }));

  let stageMarkdown = "";
  try {
    stageMarkdown = await fs.readFile(contextPaths.stagePath, "utf8");
  } catch {}

  let onboardingRequired = false;
  try {
    const agentsContent = await fs.readFile(path.join(metadata.project.root, "AGENTS.md"), "utf8");
    const markerPresent = agentsContent.includes("<!-- devflow:onboarding-required -->");
    // Work that already produced an archive or an Evidence Packet proves the
    // repository is in use, so /onboard is no longer the honest next step.
    onboardingRequired = markerPresent && !(await hasRunArtifacts(metadata.project.root));
  } catch {}

  const evidence = classifyWorkEvidence(currentWork, findings, review, stageMarkdown);

  // Preconditions from reference/routing.md: invalid config and an unusable
  // overview must outrank any stage decision, for every caller (status/help/mode).
  const configInvalid = config.state === "invalid";
  let overviewState: "missing" | "stale" | "oversized" | "fresh" | null = null;
  try {
    const { runOverviewCheck } = await import("./overview-integrity.js");
    const overview = await runOverviewCheck(metadata.project.root);
    if (overview && typeof overview === "object" && typeof overview.status === "string") {
      if (overview.status === "oversized") {
        overviewState = "oversized";
      } else if (overview.status === "fresh") {
        overviewState = "fresh";
      } else if (overview.status === "missing_file") {
        // `missing_file` also covers missing planning docs, which /overview cannot fix.
        const overviewExists = await fs
          .stat(path.join(metadata.project.root, "devflow", "context", "project-overview.md"))
          .then((stat) => stat.isFile())
          .catch(() => false);
        const planningReady = await Promise.all(
          ["project-plan.md", "build-plan.md"].map((name) =>
            fs
              .stat(path.join(metadata.project.root, "devflow", name))
              .then((stat) => stat.isFile())
              .catch(() => false)
          )
        ).then((results) => results.every(Boolean));
        overviewState = !overviewExists && planningReady ? "missing" : null;
      } else if (
        overview.status === "stale_hash" ||
        overview.status === "missing_hash" ||
        overview.status === "uncompiled_stub" ||
        overview.status === "placeholder_leak"
      ) {
        overviewState = "stale";
      } else {
        // planning_invalid: /overview cannot succeed yet, so routing has no opinion.
        overviewState = null;
      }
    }
  } catch {
    overviewState = null;
  }

  const warnings: StatusWarning[] = [
    ...metadata.warnings,
    ...config.warnings,
    ...currentWork.warnings,
    ...findings.warnings,
    ...runState.warnings,
    ...review.warnings,
    ...gitWarnings,
    ...findDrift(currentWork, git, evidence)
  ];
  const completion = selectCompletion(
    currentWork,
    findings,
    git,
    stageMarkdown,
    review,
    config.values,
    evidence
  );
  const nextAction = selectNextAction(
    currentWork,
    findings,
    stageMarkdown,
    evidence,
    completion,
    config.values,
    onboardingRequired,
    configInvalid,
    overviewState
  );

  return {
    schemaVersion: metadata.schemaVersion,
    health: warnings.length > 0 || findings.blockers.length > 0 ||
      (currentWork.state === "active" && evidence.verification === "failed") ||
      isReviewBlocked(review, config.values, currentWork, runState.mode)
      ? "warning"
      : "ok",
    project: metadata.project,
    devflow: metadata.devflow,
    configuration: {
      path: config.path,
      state: config.state,
      values: config.values
    },
    activity: {
      state: runState.state,
      mode: runState.mode,
      command: runState.command,
      status: runState.status,
      freshness: runState.freshness,
      summary: runState.summary,
      detail: runState.detail,
      boundary: runState.boundary,
      startedAt: runState.startedAt,
      updatedAt: runState.updatedAt,
      resumeCommand: runState.resumeCommand,
      progress: runState.progress,
      feature: runState.feature
    },
    currentWork: formatCurrentWork(currentWork),
    activeRuns: statusActiveRuns,
    worktreeRuns,
    findings: formatFindings(findings),
    review: statusReview,
    ideas,
    git,
    completion,
    nextAction,
    warnings
  };
}

  formatHuman(
    status: ProjectStatus,
    options: HumanStatusOptions = {}
  ): string {
  const style = createTextStyle(options.color === true);
  const adapters = status.devflow.adapters.length > 0
    ? status.devflow.adapters.join(", ")
    : "none detected";

  const lines = [
    `${style.bold(style.cyan("Nexus-DevFlow Status"))}  ${style.bold(status.project.name)}`,
    "",
    formatSection("Project", style),
    formatRow("Path", status.project.root, style),
    formatRow("Version", status.devflow.version || "unknown", style),
    formatRow("Adapters", adapters, style),
    formatRow("Config", formatConfigValue(status.configuration.state), style),
    formatRow(
      "Review exec.",
      status.configuration.values.review.independentExecution,
      style
    ),
    formatRow(
      "Execution",
      `tier: ${status.configuration.values.execution.tier}, gate: ${status.configuration.values.delivery.gate}`,
      style
    ),
    formatRow("Quality gates", formatQualityGates(status.configuration.values.qualityGates.regular), style),
    "",
    formatSection("Progress", style),
    formatRow("Progress", formatWorkValue(status.currentWork, style), style)
  ];

  if (status.activity && status.activity.state === "recorded" && status.activity.command) {
    lines.push(
      formatRow("Activity", formatActivityValue(status.activity, style), style)
    );
  }

  if (status.currentWork.state === "active") {
    lines.push(
      formatRow(
        "Steps",
        `${status.currentWork.completed}/${status.currentWork.total} complete`,
        style
      )
    );

    if (status.currentWork.nextStep) {
      lines.push(formatRow("Next step", status.currentWork.nextStep.title, style));
    }
  }

  if (status.activeRuns && status.activeRuns.length > 0) {
    lines.push(
      formatRow(
        "Spec Queue",
        `${status.activeRuns.length} active (${status.activeRuns.map((r) => r.runId).join(", ")})`,
        style
      )
    );
  }

  if (status.worktreeRuns && status.worktreeRuns.length > 0) {
    lines.push(
      formatRow(
        "Worktree runs",
        `${status.worktreeRuns.length} across worktrees`,
        style
      )
    );
    for (const wtRun of status.worktreeRuns) {
      const scopeLabel = wtRun.isCurrentWorktree ? "current" : path.basename(wtRun.worktreePath);
      const actLabel = wtRun.activity?.command
        ? `/${wtRun.activity.command}:${wtRun.activity.status || "recorded"}`
        : wtRun.stage;
      const handoffNote = wtRun.handoff?.notes || wtRun.handoff?.nextStep || "";
      const suffix = handoffNote ? ` — ${handoffNote}` : "";
      lines.push(`    - ${wtRun.runId} [${scopeLabel}] (${actLabel})${suffix}`);
    }
  }

  lines.push(
    formatRow("Findings", formatFindingsValue(status.findings, style), style)
  );

  if (status.review && status.review.state !== "none") {
    lines.push(
      formatRow("Review", formatReviewValue(status.review, style), style)
    );
  }

  lines.push(
    formatRow("Completion", formatCompletionValue(status.completion, style), style),
    "",
    formatSection("Git", style)
  );
  const gitStatusFailed = status.warnings.some((warning) => warning.code === "git_status_unavailable");
  appendGitLines(lines, status.git, style, gitStatusFailed);

  if (status.warnings.length > 0) {
    lines.push("", formatSection("Attention", style));

    for (const warning of status.warnings) {
      lines.push(`  ${style.yellow("!")} ${style.yellow(warning.message)}`);
    }
  }

  lines.push("", formatSection("Next action", style));

  if (status.nextAction.command) {
    lines.push(`  ${style.bold(style.brightCyan(status.nextAction.command))}`);
  }

  lines.push(`  ${status.nextAction.reason}`);
  return lines.join("\n");
}

  shouldUseColor(
    isTTY: boolean | undefined = process.stdout.isTTY,
    environment: NodeJS.ProcessEnv = process.env
  ): boolean {
    return shouldUseColor(isTTY, environment);
  }
}

function formatConfigValue(state: ProjectConfigState): string {
  if (state === "project") {
    return "project settings";
  }

  if (state === "invalid") {
    return "invalid, using defaults";
  }

  return "built-in defaults";
}

function formatQualityGates(gates: QualityGatePolicy): string {
  return `spec ${gates.specCheck}, audit ${gates.audit}, review ${gates.independentReview}, check ${gates.check}, try guide ${gates.tryGuide}`;
}

function shouldUseColor(
  isTTY: boolean | undefined = process.stdout.isTTY,
  environment: NodeJS.ProcessEnv = process.env
): boolean {
  return isTTY === true && !Object.hasOwn(environment, "NO_COLOR");
}

function formatSection(label: string, style: TextStyle): string {
  return style.bold(label);
}

function formatRow(label: string, value: string, style: TextStyle): string {
  return `  ${style.cyan(label.padEnd(14))}${value}`;
}

function formatReviewValue(review: StatusReview, style: TextStyle): string {
  const reviewer = review.reviewerAdapter || review.requestedReviewer;
  const model = review.reviewerModel || review.requestedModel;
  const execution = review.actualExecution || review.requestedExecution;
  const reviewerLabel = reviewer && model ? `${reviewer}/${model}` : reviewer || model;

  const parts: string[] = [review.state];
  if (review.verdict) {
    parts.push(`verdict ${review.verdict}`);
  }
  if (review.checkResult) {
    parts.push(`check ${review.checkResult}`);
  }
  parts.push(`freshness ${review.freshness}`);
  if (reviewerLabel) {
    parts.push(execution ? `(${reviewerLabel}, ${execution})` : `(${reviewerLabel})`);
  } else if (execution) {
    parts.push(`(${execution})`);
  }
  return review.freshness === "stale"
    ? style.yellow(parts.join(", "))
    : parts.join(", ");
}

function formatReview(review: IndependentReviewSummary): StatusReview {
  return {
    state: review.state,
    freshness: review.freshness,
    verdict: review.verdict,
    checkResult: review.checkResult,
    targetCommit: review.targetCommit,
    requestedReviewer: review.requestedReviewer,
    requestedModel: review.requestedModel,
    requestedExecution: review.requestedExecution,
    reviewerAdapter: review.reviewerAdapter,
    reviewerModel: review.reviewerModel,
    actualExecution: review.actualExecution,
    warnings: review.warnings.map((warning) => ({
      code: warning.code,
      message: warning.message
    }))
  };
}

function formatActivityValue(activity: StatusActivity, style: TextStyle): string {
  if (activity.state !== "recorded" || !activity.command) {
    return style.dim("none");
  }

  const parts = [`/${activity.command}`];
  if (activity.status) {
    parts.push(
      activity.status === "running"
        ? style.brightCyan(activity.status)
        : activity.status === "ready"
        ? style.green(activity.status)
        : activity.status === "blocked"
        ? style.red(activity.status)
        : activity.status
    );
  }

  if (activity.progress) {
    parts.push(
      `${activity.progress.current}/${activity.progress.total} ${activity.progress.label}`
    );
  }

  if (activity.boundary) {
    parts.push(`(${activity.boundary})`);
  }

  if (activity.freshness === "stale") {
    parts.push(style.yellow("[stale]"));
  }

  return parts.join(" ");
}

function formatWorkValue(work: StatusCurrentWork, style: TextStyle): string {
  if (work.state === "idle") {
    return style.dim("none");
  }

  if (work.state === "malformed") {
    return style.red("present but malformed");
  }

  const type = work.type || "work";
  const identity = work.runId
    ? `${work.runId} - ${work.title || "untitled"}`
    : work.title || "untitled";
  return style.brightCyan(`${type} ${identity}`);
}

function formatFindingsValue(
  findings: StatusFindings,
  style: TextStyle
): string {
  if (findings.total === 0) {
    return style.green("none");
  }

  const activeGroups = new Map<string, string[]>();
  for (const finding of findings.active) {
    const key = `${finding.status} ${finding.severity}`;
    activeGroups.set(key, [...(activeGroups.get(key) || []), finding.id]);
  }
  const activeCounts = [...activeGroups.entries()].map(
    ([label, ids]) => `${ids.length} ${label} (${ids.join(", ")})`
  );
  const resolvedCounts = (["closed", "accepted", "invalid"] as const)
    .map((status) => {
      const count = findings.byStatus[status] || 0;
      return count > 0 ? `${count} ${status}` : null;
    })
    .filter(Boolean);

  const parts = [...activeCounts, ...resolvedCounts];
  return parts.join(", ");
}

function formatCompletionValue(
  completion: StatusCompletion,
  style: TextStyle
): string {
  if (completion.state === "idle") {
    return style.dim("idle");
  }

  if (completion.state === "ready") {
    return style.green("ready to complete");
  }

  if (completion.state === "needs_verification") {
    return style.yellow(
      `needs verification (${completion.blockers.join("; ")})`
    );
  }

  return style.red(`blocked (${completion.blockers.join("; ")})`);
}

function appendGitLines(
  lines: string[],
  git: GitStatusSummary,
  style: TextStyle,
  gitStatusFailed: boolean = false
): void {
  if (!git.available) {
    lines.push(
      formatRow(
        "Status",
        gitStatusFailed ? style.yellow("unavailable (git status failed)") : style.red("not a Git repository"),
        style
      )
    );
    return;
  }

  const workingTree = git.clean
    ? style.green("clean")
    : style.yellow(
        `${git.changedFiles} changed ${git.changedFiles === 1 ? "file" : "files"}`
      );
  const remote = git.upstream
    ? `${git.upstream} (${git.ahead || 0} ahead, ${git.behind || 0} behind)`
    : "not configured";
  const coloredRemote = git.upstream && git.ahead === 0 && git.behind === 0
    ? style.green(remote)
    : style.yellow(remote);

  lines.push(
    formatRow("Branch", git.branch || "unknown", style),
    ...(git.isWorktree
      ? [
          formatRow(
            "Worktree",
            git.mainWorktreeRoot ? `linked worktree (main: ${git.mainWorktreeRoot})` : "linked worktree",
            style
          )
        ]
      : []),
    formatRow("Working tree", workingTree, style),
    formatRow("Remote", coloredRemote, style)
  );

  if (git.lastCommit) {
    lines.push(`  ${style.cyan("Last commit")}`, `    ${git.lastCommit}`);
  }
}

function createTextStyle(enabled: boolean): TextStyle {
  const paint = (code: number, value: string): string =>
    enabled ? `\u001b[${code}m${value}\u001b[0m` : value;

  return {
    bold: (value) => paint(1, value),
    brightCyan: (value) => paint(96, value),
    cyan: (value) => paint(36, value),
    dim: (value) => paint(2, value),
    green: (value) => paint(32, value),
    red: (value) => paint(31, value),
    yellow: (value) => paint(33, value)
  };
}

function formatCurrentWork(currentWork: CurrentWorkSummary): StatusCurrentWork {
  return {
    state: currentWork.state,
    type: currentWork.type,
    title: currentWork.title,
    status: currentWork.status,
    runId: currentWork.runId,
    completed: currentWork.completed,
    remaining: currentWork.remaining,
    total: currentWork.total,
    nextStep: currentWork.nextStep
      ? { title: currentWork.nextStep.title }
      : null
  };
}

function formatFindings(findings: FindingsSummary): StatusFindings {
  const selectFinding = (
    finding: Finding
  ): Pick<Finding, "id" | "severity" | "status" | "title"> => ({
    id: finding.id,
    severity: finding.severity,
    status: finding.status,
    title: finding.title
  });

  return {
    total: findings.total,
    byStatus: findings.byStatus,
    active: findings.items
      .filter((finding) =>
        finding.status === "unverified" ||
        finding.status === "open" ||
        finding.status === "fixed"
      )
      .map(selectFinding),
    blockers: findings.blockers.map(selectFinding)
  };
}

function selectCompletion(
  currentWork: CurrentWorkSummary,
  findings: FindingsSummary,
  git: GitStatusSummary,
  stageMarkdown?: string,
  review?: IndependentReviewSummary,
  config?: ProjectConfig,
  evidence?: WorkEvidence
): StatusCompletion {
  if (currentWork.state === "idle") {
    return { state: "idle", blockers: [] };
  }

  if (currentWork.state === "malformed") {
    return {
      state: "blocked",
      blockers: ["current work contract is malformed"]
    };
  }

  const blockers: string[] = evidence ? evidence.recordFaults.map((fault) => fault.blocker) : [];

  if (evidence?.verification === "failed") {
    blockers.push("verification failed");
  }

  if (currentWork.remaining > 0) {
    blockers.push(`${currentWork.remaining} checklist steps remain`);
  }

  if (findings.blockers.length > 0) {
    blockers.push(
      `blocking findings ${findings.blockers.map((finding) => finding.id).join(", ")}`
    );
  }

  if (!git.available) {
    blockers.push("Git repository is unavailable");
  }

  if (review && config) {
    const isGateActive = config.qualityGates.regular.independentReview === "always";
    if (review.state === "changes-requested") {
      blockers.push("independent review requested changes");
    } else if (review.state === "pending") {
      blockers.push("independent review is pending");
    } else if (isGateActive && review.state === "none") {
      blockers.push("independent review is required");
    } else if (review.state === "passed" && review.freshness !== "current") {
      blockers.push("independent review receipt is stale");
    }
  }

  if (blockers.length > 0) {
    return { state: "blocked", blockers };
  }

  const isVerified = Boolean(
    stageMarkdown &&
    (/ready\s+for\s+\/complete|Passed\s+->\s+Ready|\/complete/i.test(stageMarkdown) ||
     /Current Stage:\s*check\s*\(Passed/i.test(stageMarkdown))
  );

  if (
    (evidence && evidence.verification === "verified") ||
    (!evidence && (isVerified ||
      currentWork.status?.toLowerCase().includes("verified") ||
      currentWork.status?.toLowerCase().includes("ready")))
  ) {
    return {
      state: "ready",
      blockers: []
    };
  }

  return {
    state: "needs_verification",
    blockers: [evidence?.verification === "incomplete"
      ? "verification is incomplete"
      : "verification evidence is not persisted"]
  };
}

function selectNextAction(
  currentWork: CurrentWorkSummary,
  findings: FindingsSummary,
  stageMarkdown?: string,
  evidence?: WorkEvidence,
  completion?: StatusCompletion,
  config?: ProjectConfig,
  onboardingRequired = false,
  configInvalid = false,
  overviewState?: "missing" | "stale" | "oversized" | "fresh" | null
): StatusNextAction {
  if (configInvalid) {
    return {
      command: "/devflow-help doctor",
      reason: "devflow/config.json is invalid. A human must correct the file before any stage can be trusted."
    };
  }

  if (currentWork.state === "malformed") {
    return {
      command: "/devflow-help doctor",
      reason: "Repair the stage or spec contract before continuing."
    };
  }

  if (
    currentWork.state === "idle" &&
    (overviewState === "missing" || overviewState === "stale" || overviewState === "oversized")
  ) {
    return {
      command: "/overview",
      reason: "project-overview.md is missing, stale, or oversized. Regenerate it before choosing the next stage."
    };
  }
  if (currentWork.state === "active" && evidence) {
    if (evidence.recordFaults.length > 0) {
      return {
        command: "/devflow-help doctor",
        reason: `Diagnose ${evidence.recordFaults.map((fault) => fault.path).join(" and ")} before continuing: ${evidence.recordFaults.map((fault) => fault.blocker).join("; ")}.`
      };
    }

    if (evidence.verification === "failed") {
      return {
        command: "/implement",
        reason: "Verification failed. Repair the current work before running /check again."
      };
    }
  }

  // 1. Authoritative Next Action from current-stage.md
  if (stageMarkdown) {
    const stageNextActionMatch = stageMarkdown.match(
      /^-\s+(?:\*\*)?Next Action(?:\*\*)?:\s*`?(\/[^\r\n`]+)`?/im
    );
    const stageNextAction = stageNextActionMatch?.[1]?.trim();

    const rawStage = stageMarkdown.match(
      /^-\s+(?:\*\*)?Current Stage(?:\*\*)?:\s*`?([^\r\n`]+)`?/im
    )?.[1]?.trim();

    if (
      stageNextAction &&
      !stageNextAction.toLowerCase().includes("none") &&
      !stageNextAction.toLowerCase().startsWith("/idle")
    ) {
      const isReadyForComplete =
        stageNextAction.startsWith("/complete") ||
        /ready\s+for\s+\/complete/i.test(rawStage || "");
      const reason = isReadyForComplete
        ? "Verification passed. Ready to complete, archive, and merge."
        : `Continue active stage at ${rawStage || stageNextAction}.`;
      return {
        command: stageNextAction,
        reason
      };
    }
  }

  if (currentWork.state === "active") {
    if (currentWork.nextStep) {
      const runSuffix = currentWork.runId ? ` ${currentWork.runId}` : "";
      return {
        command: `/implement${runSuffix}`,
        reason: `Resume active work with ${currentWork.nextStep.title}.`
      };
    }

    const openBlocker = findings.blockers.find(
      (finding) => finding.status === "open"
    );
    if (openBlocker) {
      return {
        command: "/implement",
        reason: `Repair blocking finding ${openBlocker.id}.`
      };
    }

    const fixedBlocker = findings.blockers.find(
      (finding) => finding.status === "fixed"
    );
    if (fixedBlocker) {
      return {
        command: "/check",
        reason: `Re-verify fixed finding ${fixedBlocker.id}.`
      };
    }

    if (evidence && evidence.verification !== "verified") {
      return {
        command: "/check",
        reason: evidence.verification === "incomplete"
          ? "Verification is incomplete. Finish checking the current work."
          : "All build steps are checked, but verification is not persisted."
      };
    }

    if (completion && completion.state !== "ready") {
      return {
        command: "/devflow-help doctor",
        reason: `Resolve completion blockers before continuing: ${completion.blockers.join("; ")}.`
      };
    }

    return {
      command: "/complete",
      reason: "The current work is verified and ready for its final safety pass."
    };
  }

  const openBlocker = findings.blockers.find(
    (finding) => finding.status === "open"
  );
  if (openBlocker) {
    return {
      command: `/fix ${openBlocker.id}`,
      reason: "Start a tracked repair for the blocking finding."
    };
  }

  if (onboardingRequired) {
    return {
      command: "/onboard",
      reason: "Repository has not been onboarded yet (AGENTS.md has the onboarding marker). Run /onboard first."
    };
  }

  if (config && (!config.execution.autoApproveSpec || config.workflow.stepReview === "every")) {
    return {
      command: "/feature",
      reason: "Workspace is idle (guided spec-first mode). Draft and review the next spec with /feature."
    };
  }

  return {
    command: "/devflow-mode",
    reason: "Workspace is idle. Run /devflow-mode for autonomous delivery, or /feature to slice and review a spec first."
  };
}

function classifyWorkEvidence(
  currentWork: CurrentWorkSummary,
  findings: FindingsSummary,
  review?: IndependentReviewSummary,
  stageMarkdown?: string
): WorkEvidence {
  const status = currentWork.status?.trim().toLowerCase() || "";
  const isVerifiedByStage = Boolean(
    stageMarkdown &&
    (/ready\s+for\s+\/complete|Passed\s+->\s+Ready|\/complete/i.test(stageMarkdown) ||
     /Current Stage:\s*check\s*\(Passed/i.test(stageMarkdown))
  );

  const isFailedByStage = Boolean(
    stageMarkdown &&
    (/check\s*\(Failed/i.test(stageMarkdown) || /verification failed/i.test(stageMarkdown))
  );

  const verification = status === "verification failed" || status === "failed" || isFailedByStage
    ? "failed"
    : status === "verification incomplete" || status === "incomplete"
      ? "incomplete"
      : status === "verified" || status.includes("verified") || status === "ready" || status.includes("ready") || isVerifiedByStage
        ? "verified"
        : "missing";
  const recordFaults: WorkEvidence["recordFaults"] = [];

  if (review?.state === "malformed") {
    recordFaults.push({
      blocker: "independent review record is malformed",
      path: "devflow/context/review.md"
    });
  }

  for (const warning of findings.warnings) {
    const blocker = warning.code === "malformed_findings"
      ? "findings record is malformed"
      : warning.code === "invalid_findings_path"
        ? "findings path is not a regular file"
        : warning.code === "unsafe_findings_path"
          ? "findings path is a symbolic link and was not read"
          : null;
    if (blocker) {
      recordFaults.push({ blocker, path: "devflow/context/findings.md" });
    }
  }

  return { verification, recordFaults };
}

function isReviewBlocked(
  review: IndependentReviewSummary,
  config: ProjectConfig,
  currentWork: CurrentWorkSummary,
  runMode?: string
): boolean {
  return review.state === "malformed" ||
    review.state === "pending" ||
    review.state === "changes-requested" ||
    (review.state === "passed" && review.freshness !== "current") ||
    (review.state === "none" &&
      currentWork.state === "active" &&
      selectIndependentReviewPolicy(config, review, runMode) === "always");
}

function selectIndependentReviewPolicy(
  config: ProjectConfig,
  review: IndependentReviewSummary,
  runMode?: string
): QualityGatePolicy["independentReview"] {
  const workflow = review.workflow || (runMode === "continuous" ? "continuous" : "regular");
  return config.qualityGates[workflow].independentReview;
}

function findDrift(
  currentWork: CurrentWorkSummary,
  git: GitStatusSummary,
  evidence?: WorkEvidence
): StatusWarning[] {
  if (currentWork.state !== "active") {
    return [];
  }

  const warnings: StatusWarning[] = [];

  if (git.available && (git.branch === "main" || git.branch === "master")) {
    warnings.push({
      code: "active_work_on_default_branch",
      message: `Active ${currentWork.type || "work"} is running on the default branch.`
    });
  }

  if (currentWork.total > 0 && currentWork.remaining === 0 && evidence?.verification !== "verified") {
    warnings.push({
      code: "completed_steps_not_released",
      message: "All checklist steps are checked, but run has not been verified yet. Run /check."
    });
  }

  return warnings;
}

async function readProjectStatus(
  startPath: string = process.cwd()
): Promise<ProjectStatus> {
  const engine = new ProjectStatusEngine(startPath);
  return engine.getStatus();
}

function formatHumanStatus(
  status: ProjectStatus,
  options: HumanStatusOptions = {}
): string {
  const engine = new ProjectStatusEngine(status.project?.root || process.cwd());
  return engine.formatHuman(status, options);
}

export {
  classifyWorkEvidence,
  formatHumanStatus,
  isReviewBlocked,
  readProjectStatus,
  selectCompletion,
  shouldUseColor
};

