import path from "node:path";
import { readProjectStatus, type ProjectStatus } from "./status.js";
import { readFindings, type FindingsSummary } from "./findings.js";
import { readProjectConfig, type ProjectConfig } from "./project-config.js";
import {
  inspectRunEvidence,
  type EvidenceArtifact,
  type RunEvidenceSummary
} from "./evidence-packet.js";

export type { EvidenceArtifact, RunEvidenceSummary };

export interface GatekeeperEngineOptions {
  config?: ProjectConfig;
}

export interface GateEvaluateOptions {
  strict?: boolean;
  allowUnverified?: boolean;
  requireEvidenceArtifacts?: boolean;
  status?: ProjectStatus;
  workflow?: "regular" | "continuous";
}

export interface GateReport {
  passed: boolean;
  exitCode: 0 | 1;
  strict: boolean;
  completionState: string;
  violations: string[];
  warnings: string[];
  findingsBlockers: number;
  remainingTasks: number;
  evidence: RunEvidenceSummary;
  /**
   * What the working tree looked like when the gate ran. A gate that says
   * "safe to merge" without looking at uncommitted work is lying to the user.
   */
  workingTree: {
    available: boolean;
    clean: boolean | null;
    changedFiles: number;
  };
  twoStage: {
    stage1SpecFidelity: boolean;
    stage2CodeQuality: boolean;
  };
  summary: string;
}

import { ActiveContextEngine, type ActiveTaskContext } from "./active-context-engine.js";

export class GatekeeperEngine {
  public readonly projectRoot: string;
  private readonly options: GatekeeperEngineOptions;
  private cachedConfig: ProjectConfig | null = null;
  public readonly context: ActiveContextEngine;

  constructor(projectRoot: string = process.cwd(), options: GatekeeperEngineOptions = {}) {
    this.projectRoot = path.resolve(projectRoot);
    this.options = options;
    this.context = new ActiveContextEngine(this.projectRoot);
    if (options.config) {
      this.cachedConfig = options.config;
    }
  }

  /**
   * Retrieves active task context through composed ActiveContextEngine.
   */
  public async getActiveContext(): Promise<ActiveTaskContext> {
    return this.context.getActiveContext();
  }


  /**
   * Resolves project configuration from devflow/config.json or defaults.
   */
  public async getConfig(): Promise<ProjectConfig> {
    if (this.cachedConfig) {
      return this.cachedConfig;
    }
    const resolved = await readProjectConfig(this.projectRoot);
    this.cachedConfig = resolved.values;
    return this.cachedConfig;
  }

  /**
   * Retrieves parsed findings ledger summary and active blockers.
   */
  public async getFindings(): Promise<FindingsSummary> {
    return readFindings(this.projectRoot);
  }

  /**
   * Evaluates Two-Stage quality criteria (Stage 1 Spec Fidelity, Stage 2 Code Quality).
   */
  public async evaluate(options: GateEvaluateOptions = {}): Promise<GateReport> {
    const config = await this.getConfig();
    const workflow = options.workflow || "regular";
    const gatePolicy = config.qualityGates[workflow] || config.qualityGates.regular;

    // Resolve strict mode: explicit override takes precedence, else check policy
    const isStrict = options.strict !== undefined
      ? options.strict
      : gatePolicy.check === "always";

    const status =
      options.status ||
      (await readProjectStatus(this.projectRoot, { freshGitStatus: true }));
    const violations: string[] = [];
    const warnings: string[] = [];

    // Stage 2 Check: Active Findings Blockers (P0 / P1 in open or fixed status)
    const blockers = status.findings.blockers || [];
    for (const blocker of blockers) {
      violations.push(
        `Finding ${blocker.id} [${blocker.severity}] (${blocker.status}): ${blocker.title}`
      );
    }

    // Unverified Hypotheses (P0 / P1 not yet reproduced by run) & Advisory Findings (P2 / P3)
    for (const item of status.findings.active || []) {
      if ((item.severity === "P0" || item.severity === "P1") && item.status === "unverified") {
        if (options.allowUnverified === false) {
          violations.push(
            `Unverified Hypothesis ${item.id} [${item.severity}] (unverified): ${item.title}`
          );
        } else {
          warnings.push(
            `Unverified Hypothesis ${item.id} [${item.severity}] (unverified): ${item.title}`
          );
        }
      } else if (
        (item.severity === "P2" || item.severity === "P3") &&
        (item.status === "open" || item.status === "unverified")
      ) {
        warnings.push(
          `Advisory Finding ${item.id} [${item.severity}] (${item.status}): ${item.title}`
        );
      }
    }

    // Status warnings
    for (const w of status.warnings || []) {
      warnings.push(`Warning (${w.code}): ${w.message}`);
    }

    const resolvedRunId =
      status.currentWork.runId ||
      (status.activeRuns.length === 1 ? status.activeRuns[0]?.runId : undefined) ||
      null;

    // Stage 1 Check: Malformed spec/stage contract and uncompleted tasks in Living Spec
    const remaining = status.currentWork.remaining;
    if (status.currentWork.state === "malformed") {
      const detail =
        status.warnings.find((w) => /current_work/i.test(w.code))?.message ||
        "Current work spec or stage contract is malformed.";
      violations.push(
        `Living spec '${resolvedRunId || "active"}' is malformed: ${detail}`
      );
    } else if (status.currentWork.state === "active" && remaining > 0) {
      violations.push(
        `Living spec '${status.currentWork.runId || "active"}' has ${remaining} uncompleted task(s)`
      );
    }

    // Strict mode verification check
    if (isStrict && status.currentWork.state === "active") {
      if (status.completion.state === "needs_verification" || status.completion.state === "blocked") {
        violations.push(
          `Living spec '${resolvedRunId || "active"}' is unverified (run /check before delivery)`
        );
      }
    } else if (isStrict && status.completion.state === "blocked" && status.currentWork.state !== "malformed") {
      const detail = status.completion.blockers.join("; ") || "completion blocked";
      violations.push(`Completion gate is blocked: ${detail}`);
    }

    // Independent review policy check
    if (gatePolicy.independentReview === "always" && status.currentWork.state === "active") {
      if (status.review && (status.review.verdict !== "passed" || status.review.freshness !== "current")) {
        const reviewSummary = `verdict: ${status.review.verdict || "none"}, freshness: ${status.review.freshness}`;
        if (isStrict) {
          violations.push(
            `Independent review required by policy (${gatePolicy.independentReview}) but review is not verified (${reviewSummary})`
          );
        } else {
          warnings.push(
            `Independent review is recommended by policy (${gatePolicy.independentReview}) but review is not verified (${reviewSummary})`
          );
        }
      }
    }



    const evidence = await inspectRunEvidence(this.projectRoot, resolvedRunId);
    for (const evidenceWarning of evidence.warnings) {
      warnings.push(`Warning (evidence_packet): ${evidenceWarning}`);
    }

    if (status.currentWork.state === "active" && !evidence.present) {
      const targetRunId = resolvedRunId || "active";
      if (options.requireEvidenceArtifacts === true) {
        violations.push(
          `Missing durable evidence artifacts in devflow/reports/${targetRunId}/ (missing_evidence_artifacts)`
        );
      } else if (
        isStrict &&
        status.completion.state === "ready" &&
        config.delivery.gate === "option-a-evidence-packet"
      ) {
        warnings.push(
          `Warning (missing_evidence_artifacts): No durable proof files found in devflow/reports/${targetRunId}/. Save /check outputs before Option A handoff.`
        );
      }
    }

    const stage1SpecFidelity =
      status.currentWork.state !== "malformed" &&
      remaining === 0 &&
      (
        status.currentWork.state === "idle" ||
        status.completion.state === "ready" ||
        !isStrict
      );
    const stage2CodeQuality = blockers.length === 0;

    // The gate must look at the working tree, not just the ledgers: a report that
    // calls an uncommitted workspace clean is the exact dishonesty FIELDTEST hit.
    const workingTree = {
      available: status.git.available === true,
      clean: status.git.clean,
      changedFiles: status.git.changedFiles ?? 0
    };
    const hasUncommittedWork = workingTree.available && workingTree.clean === false;

    if (!workingTree.available) {
      warnings.push(
        "Warning (working_tree_unavailable): Could not read Git status, so uncommitted work was not checked."
      );
    } else if (hasUncommittedWork) {
      warnings.push(
        `Warning (uncommitted_changes): ${workingTree.changedFiles} file(s) are uncommitted or untracked in this checkout. Commit them inside the task branch before treating the work as delivered.`
      );
    }

    const passed = violations.length === 0;
    const exitCode: 0 | 1 = passed ? 0 : 1;

    let summary = "";
    if (passed) {
      if (hasUncommittedWork) {
        summary =
          `Quality Gate Passed: No blockers in the ledgers, but ${workingTree.changedFiles} file(s) are uncommitted in the working tree.`;
      } else if (!workingTree.available) {
        summary =
          "Quality Gate Passed: No blockers in the ledgers; Git status was unavailable, so uncommitted work was not checked.";
      } else {
        summary =
          status.currentWork.state === "idle"
            ? "Quality Gate Passed: Workspace is clean with 0 blockers."
            : "Quality Gate Passed: Active run satisfies all gatekeeper criteria (Stage 1 Spec & Stage 2 Quality).";
      }
    } else {
      summary = `Quality Gate Failed: ${violations.length} blocker(s) detected.`;
    }

    return {
      passed,
      exitCode,
      strict: isStrict,
      completionState: status.completion.state,
      violations,
      warnings,
      findingsBlockers: blockers.length,
      remainingTasks: remaining,
      evidence,
      workingTree,
      twoStage: {
        stage1SpecFidelity,
        stage2CodeQuality
      },
      summary
    };
  }
}
