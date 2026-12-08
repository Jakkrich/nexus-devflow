#!/usr/bin/env node

import fs from "node:fs/promises";
import fsSync from "node:fs";
import path from "node:path";
import readline from "node:readline/promises";
import { fileURLToPath } from "node:url";
import {
  formatHumanStatus,
  readProjectStatus,
  shouldUseColor
} from "../lib/status.js";
import {
  addIdea,
  formatIdeasHuman,
  readIdeas
} from "../lib/ideas.js";
import {
  addFinding,
  formatFindingsHuman,
  readFindings,
  resolveFinding,
  type FindingSeverity,
  type FindingStatus
} from "../lib/findings.js";
import {
  formatDoctorHuman,
  runDoctor
} from "../lib/doctor.js";
import {
  runOverviewCheck,
  runOverviewStamp
} from "../lib/overview-integrity.js";
import {
  executeCompletionArchive,
  prepareCompletionArchive
} from "../lib/completion-archive.js";
import {
  formatHistoryHuman,
  readHistory
} from "../lib/history.js";
import {
  evaluateGate,
  formatGateReport
} from "../lib/gatekeeper.js";
import {
  formatCheckPipelineReport,
  runCheckPipeline
} from "../lib/check-pipeline.js";
import {
  startMcpServer
} from "../lib/mcp.js";
import {
  installGitHook,
  uninstallGitHooks,
  type GitHookType
} from "../lib/git-hooks.js";
import {
  createSpinner,
  createStyle,
  formatVersionTransition,
  promptCheckbox,
  promptConfirm,
  renderHeaderBox,
  renderStepHeader
} from "../lib/ui.js";
import {
  formatCommitEvidenceHuman,
  evaluateReuseForCommand,
  recordCommitCheck
} from "../lib/commit-evidence.js";
import { allocateRunningId, evaluateWorktreeGuard } from "../lib/branch-context.js";
import {
  ADAPTER_CLI_CHOICES,
  normalizeLogicalAdapter
} from "../lib/adapters.js";
import {
  applyPreparedUpdate,
  prepareUpdate,
  type PreparedUpdate,
  validateInstallDestinations
} from "../lib/update.js";
import {
  applyUninstall,
  prepareUninstall,
  type PreparedUninstall
} from "../lib/uninstall.js";
import {
  type DevFlowRole,
  getExtrasSkillCatalog,
  installExtrasSkill,
  installExtrasSkills,
  listInstalledSkills,
  removeExtraSkill,
  syncSkills
} from "../lib/skill-manager.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const packageRoot = findPackageRoot(__dirname);
const templateRoot = path.join(packageRoot, "template");

const roleChoices = new Set(["dev", "sa", "full"]);

function parseAdapterFlagValue(value: string | undefined): string {
  const normalized = value?.trim().toLowerCase();
  if (!normalized || !ADAPTER_CLI_CHOICES.has(normalized)) {
    throw new Error(
      `Invalid --adapter value "${value}". Expected one of: codex, antigravity, claude, copilot, opencode, grok, cursor (alias for grok), both, all`
    );
  }
  return normalizeLogicalAdapter(normalized) ?? normalized;
}

interface CliOptions {
  command:
  | "install"
  | "status"
  | "update"
  | "uninstall"
  | "eject"
  | "idea"
  | "ideas"
  | "findings"
  | "doctor"
  | "overview"
  | "complete"
  | "archive"
  | "check-gate"
  | "verify-layers"
  | "evidence"
  | "id"
  | "hook"
  | "mcp"
  | "skill"
  | "skills";
  subcommandAction?: "add" | "list" | "resolve" | "stats" | "install" | "uninstall" | "remove" | "sync" | "update" | "upgrade" | "restore" | "stamp" | "check" | "prepare" | "archive" | "record" | "reuse";
  subcommandArg?: string;
  runId?: string;
  baseRef?: string;
  tryGuideFile?: string;
  evidenceCommand?: string;
  evidenceOutcome: "pass" | "fail" | "incomplete";
  evidenceCriteria: string[];
  evidenceArtifacts: string[];
  idSlug?: string;
  idBuildAttempt?: number;
  idIntent: "feature_spec" | "implement";
  allowDefaultBranch: boolean;
  hookType?: GitHookType;
  ideaTitle?: string;
  findingStatus?: FindingStatus;
  findingSeverity?: FindingSeverity;
  findingId?: string;
  findingLocation?: string;
  findingImpact?: string;
  findingRemediation?: string;
  blockersOnly: boolean;
  fix: boolean;
  statsOnly: boolean;
  strict: boolean;
  target: string | null;
  adapter: string;
  role: DevFlowRole;
  force: boolean;
  dryRun: boolean;
  help: boolean;
  json: boolean;
  version: boolean;
  yes: boolean;
  keepHistory: boolean;
}

async function main(args: readonly string[] = process.argv.slice(2)): Promise<void> {
  const options = parseArgs(args);

  if (options.help) {
    printHelp();
    return;
  }

  if (options.version) {
    console.log(readPackageVersion());
    return;
  }

  const targetDir = path.resolve(process.cwd(), options.target || ".");

  if (options.command === "mcp") {
    startMcpServer(targetDir);
    return;
  }

  if (options.command === "status") {

    const status = await readProjectStatus(targetDir);
    console.log(
      options.json
        ? JSON.stringify(status, null, 2)
        : formatHumanStatus(status, { color: shouldUseColor() })
    );
    return;
  }

  if (options.command === "check-gate") {
    const report = await evaluateGate(targetDir, {
      strict: options.strict,
      color: shouldUseColor()
    });

    if (options.json) {
      console.log(JSON.stringify(report, null, 2));
    } else {
      console.log(formatGateReport(report, { color: shouldUseColor() }));
    }

    if (!report.passed) {
      process.exitCode = 1;
    }
    return;
  }

  if (options.command === "verify-layers") {
    const result = runCheckPipeline(targetDir, {
      planOnly: options.dryRun
    });

    if (options.json) {
      console.log(JSON.stringify(result, null, 2));
    } else {
      console.log(formatCheckPipelineReport(result));
    }

    if (!result.passed) {
      process.exitCode = 1;
    }
    return;
  }

  if (options.command === "overview") {
    const result =
      options.subcommandAction === "stamp"
        ? await runOverviewStamp(targetDir, { dryRun: options.dryRun })
        : await runOverviewCheck(targetDir);

    if (options.json) {
      console.log(JSON.stringify(result, null, 2));
    } else {
      const style = createStyle(shouldUseColor());
      const prefix = result.ok ? style.green("✔") : style.red("✖");
      const line = `${prefix} ${style.bold(result.message)}`;
      if (result.ok) {
        console.log(line);
      } else {
        console.error(line);
        for (const issue of result.issues) {
          console.error(`  - ${style.yellow(issue.file)}: ${issue.remediation}`);
        }
      }
    }

    if (!result.ok) {
      process.exitCode = 1;
    }
    return;
  }

  if (options.command === "complete") {
    const result =
      options.subcommandAction === "archive"
        ? await executeCompletionArchive(targetDir, {
            runId: options.runId,
            baseRef: options.baseRef,
            tryGuideFile: options.tryGuideFile,
            allowDefaultBranch: options.allowDefaultBranch,
            dryRun: options.dryRun
          })
        : await prepareCompletionArchive(targetDir, {
            runId: options.runId,
            baseRef: options.baseRef,
            allowDefaultBranch: options.allowDefaultBranch
          });

    if (options.json) {
      console.log(JSON.stringify(result, null, 2));
    } else {
      const style = createStyle(shouldUseColor());
      const prefix = result.ok ? style.green("✔") : style.red("✖");
      const line = `${prefix} ${style.bold(result.message)}`;
      if (result.ok) {
        console.log(line);
        if ("annotationLine" in result && result.annotationLine) {
          console.log(`  ${style.dim(result.annotationLine)}`);
        }
        const warnings = "warnings" in result && Array.isArray(result.warnings) ? result.warnings : [];
        for (const warning of warnings) {
          console.log(`  ${style.yellow("⚠")} ${style.dim(warning)}`);
        }
        const remaining =
          "remainingSteps" in result && Array.isArray(result.remainingSteps)
            ? result.remainingSteps
            : [];
        if (remaining.length > 0) {
          console.log("");
          console.log(style.bold(style.yellow("Remaining manual steps:")));
          remaining.forEach((step, index) => {
            console.log(`  ${index + 1}. ${step}`);
          });
        }
      } else {
        console.error(line);
      }
    }

    if (!result.ok) {
      process.exitCode = 1;
    }
    return;
  }

  if (options.command === "evidence") {
    if (options.subcommandAction === "record") {
      try {
        const recorded = await recordCommitCheck(targetDir, {
          command: options.evidenceCommand || "",
          outcome: options.evidenceOutcome,
          criteria: options.evidenceCriteria,
          artifactPaths: options.evidenceArtifacts,
          runId: options.runId
        });

        if (options.json) {
          console.log(
            JSON.stringify(
              { ok: true, path: recorded.path, packet: recorded.packet, warnings: recorded.warnings },
              null,
              2
            )
          );
        } else {
          const style = createStyle(shouldUseColor());
          console.log(`\n${style.green("✔")} ${style.bold("Evidence Packet updated")}`);
          console.log(`  ${style.dim("Path:")} ${style.cyan(recorded.path ?? "(none)")}`);
          console.log(`  ${style.dim("Commit:")} ${recorded.packet.commit}`);
          console.log(`  ${style.dim("Checks:")} ${recorded.packet.checks.length}`);
          for (const check of recorded.packet.checks) {
            console.log(
              `    - ${check.command} [${check.outcome}]` +
                (check.criteria.length > 0 ? ` criteria: ${check.criteria.join(", ")}` : "")
            );
          }
          for (const warning of recorded.warnings) {
            console.log(`  ${style.yellow("⚠")} ${style.dim(warning)}`);
          }
        }
      } catch (error: unknown) {
        const message = error instanceof Error ? error.message : String(error);
        if (options.json) {
          console.log(JSON.stringify({ ok: false, error: message }, null, 2));
        } else {
          const style = createStyle(shouldUseColor());
          console.error(`${style.red("✖")} ${message}`);
        }
        process.exitCode = 1;
      }
      return;
    }

    // Default: reuse check
    const report = await evaluateReuseForCommand(targetDir, {
      command: options.evidenceCommand || "",
      criteria: options.evidenceCriteria,
      runId: options.runId
    });

    if (options.json) {
      console.log(JSON.stringify(report, null, 2));
    } else {
      console.log(formatCommitEvidenceHuman(report));
    }

    if (!report.reusable) {
      process.exitCode = 1;
    }
    return;
  }

  if (options.command === "id") {
    if (options.subcommandAction === "check") {
      const targetRunId = options.runId?.trim();
      if (!targetRunId) {
        const message = "`id guard` needs the run you are about to start: --run-id <id>.";
        if (options.json) {
          console.log(JSON.stringify({ ok: false, error: message }, null, 2));
        } else {
          console.error(`${createStyle(shouldUseColor()).red("✖")} ${message}`);
        }
        process.exitCode = 1;
        return;
      }
      const guard = await evaluateWorktreeGuard(targetDir, targetRunId, {
        intent: options.idIntent
      });
      if (options.json) {
        console.log(JSON.stringify(guard, null, 2));
      } else {
        const style = createStyle(shouldUseColor());
        if (guard.allowed) {
          console.log(
            `${style.green("✔")} ${targetRunId} may start here (${guard.mode ?? "isolated_worktree"}).`
          );
        } else {
          console.error(`${style.red("✖")} ${targetRunId} cannot start here: ${guard.reason}.`);
          console.error(`  ${style.dim("Worktree:")} ${guard.conflictingWorktreePath ?? "unknown"}`);
          console.error(`  ${style.dim("Action  :")} ${guard.recommendedAction}`);
        }
      }
      if (!guard.allowed) {
        process.exitCode = 1;
      }
      return;
    }

    try {
      const allocated = await allocateRunningId(targetDir, {
        slug: options.idSlug || "",
        buildAttempt: options.idBuildAttempt,
        intent: options.idIntent
      });

      if (options.json) {
        console.log(
          JSON.stringify(
            {
              ok: true,
              id: allocated.id,
              runId: allocated.runId,
              contextPath: path.relative(targetDir, allocated.contextPath).replace(/\\/g, "/"),
              guard: {
                allowed: allocated.guard.allowed,
                mode: allocated.guard.allowed ? allocated.guard.mode : null
              }
            },
            null,
            2
          )
        );
      } else {
        const style = createStyle(shouldUseColor());
        console.log(`\n${style.green("✔")} ${style.bold(`Reserved running ID ${allocated.id}`)}`);
        console.log(`  ${style.dim("Run ID  :")} ${style.cyan(allocated.runId)}`);
        console.log(
          `  ${style.dim("Workspace:")} ${path.relative(targetDir, allocated.contextPath).replace(/\\/g, "/")}`
        );
        console.log(`  ${style.dim("Next     :")} write spec.md, then run /implement ${allocated.runId}`);
      }
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      if (options.json) {
        console.log(JSON.stringify({ ok: false, error: message }, null, 2));
      } else {
        const style = createStyle(shouldUseColor());
        console.error(`${style.red("✖")} ${message}`);
      }
      process.exitCode = 1;
    }
    return;
  }

  if (options.command === "hook") {
    if (options.subcommandAction === "uninstall") {
      const result = await uninstallGitHooks(targetDir);
      if (options.json) {
        console.log(JSON.stringify(result, null, 2));
      } else {
        const style = createStyle(shouldUseColor());
        console.log(`\n${style.green("✔")} ${style.bold(result.message)}`);
      }
      return;
    }

    // Default: install
    const hookType: GitHookType = options.hookType || "pre-commit";
    const result = await installGitHook(targetDir, hookType, { strict: options.strict });
    if (options.json) {
      console.log(JSON.stringify(result, null, 2));
    } else {
      const style = createStyle(shouldUseColor());
      if (result.success) {
        console.log(`\n${style.green("✔")} ${style.bold(result.message)}`);
        console.log(`  ${style.dim("Hook:")} ${style.cyan(result.path)}`);
      } else {
        console.error(`\n${style.red("✖")} ${style.bold(result.message)}`);
        process.exitCode = 1;
      }
    }
    return;
  }

  if (options.command === "skill" || options.command === "skills") {
    const style = createStyle(shouldUseColor());
    if (options.subcommandAction === "add" || options.subcommandAction === "install") {
      const name = options.subcommandArg || "";
      if (!name.trim()) {
        throw new Error("Bundled extra skill name is required. Example: nexus-devflow skill add browseros-neo");
      }
      const spinner = createSpinner(`Installing bundled extra skill ${name}...`).start();
      try {
        const detail = await installExtrasSkill(targetDir, name, {
          force: options.force
        });
        spinner.succeed(`Successfully installed extra skill: ${style.bold(style.cyan(detail.name))}`);
        if (options.json) {
          console.log(JSON.stringify(detail, null, 2));
        } else {
          console.log(`\n  ${style.dim("Name    :")} ${style.bold(detail.name)}`);
          if (detail.version) console.log(`  ${style.dim("Version :")} ${detail.version}`);
          if (detail.description) console.log(`  ${style.dim("Desc    :")} ${detail.description}`);
          console.log(`  ${style.dim("Adapters:")} ${detail.adapters.join(", ")}`);
          console.log(`\n${style.green("✔")} Skill ready to use! Invocable as ${style.cyan(`/${detail.name}`)} inside your AI IDE.`);
        }
      } catch (err: unknown) {
        spinner.fail(`Failed to install skill: ${err instanceof Error ? err.message : String(err)}`);
        process.exitCode = 1;
      }
      return;
    }

    if (options.subcommandAction === "remove" || options.subcommandAction === "uninstall") {
      const name = options.subcommandArg || "";
      if (!name.trim()) {
        throw new Error("Skill name is required. Example: nexus-devflow skill remove browseros-neo");
      }
      const spinner = createSpinner(`Removing skill ${name}...`).start();
      try {
        const removed = await removeExtraSkill(targetDir, name);
        if (removed) {
          spinner.succeed(`Successfully removed skill: ${style.bold(name)}`);
        } else {
          spinner.fail(`Skill "${name}" was not found or already removed.`);
        }
      } catch (err: unknown) {
        spinner.fail(`Failed to remove skill: ${err instanceof Error ? err.message : String(err)}`);
        process.exitCode = 1;
      }
      return;
    }

    if (options.subcommandAction === "sync") {
      const spinner = createSpinner("Syncing skills between adapters (.agents -> .claude)...").start();
      try {
        const res = await syncSkills(targetDir);
        spinner.succeed(`Successfully synced ${res.syncedCount} skills to .claude/skills.`);
      } catch (err: unknown) {
        spinner.fail(`Failed to sync skills: ${err instanceof Error ? err.message : String(err)}`);
        process.exitCode = 1;
      }
      return;
    }

    // Default: list
    const result = await listInstalledSkills(targetDir);
    if (options.json) {
      console.log(JSON.stringify(result, null, 2));
    } else {
      console.log(style.bold(style.cyan("\n[Nexus-DevFlow Installed Skills Inventory]")));
      console.log(style.dim(`Total Skills: ${result.totalCount} (Core: ${result.coreSkills.length}, Extras & Local Extensions: ${result.extraSkills.length})\n`));

      console.log(style.bold("📦 Core Skills (Framework Standard):"));
      console.log(`  ${result.coreSkills.map((s) => s.name).join(", ")}`);

      console.log(style.bold("\n🧩 Opt-in Extras & Local Extensions:"));
      if (result.extraSkills.length === 0) {
        console.log(style.dim("  (No extras installed. Install bundled extra with: nexus-devflow skill add browseros-neo)"));
      } else {
        for (const s of result.extraSkills) {
          const syncIcon = s.synced ? style.green("✔") : style.yellow("⚠ (desynced)");
          console.log(`  ${syncIcon} ${style.bold(style.cyan(s.name))} ${s.version ? `v${s.version}` : ""} [${s.category}]`);
          if (s.description) console.log(`     ${style.dim("Desc  :")} ${s.description}`);
        }
      }
      console.log("");
    }
    return;
  }

  if (options.command === "idea" || options.command === "ideas") {
    if (options.subcommandAction === "add") {
      const text = options.subcommandArg || "";
      if (!text.trim()) {
        throw new Error("Idea text is required. Example: nexus-devflow idea add \"My idea\"");
      }
      const created = await addIdea(targetDir, {
        text,
        title: options.ideaTitle
      });
      if (options.json) {
        console.log(JSON.stringify(created, null, 2));
      } else {
        const style = createStyle(shouldUseColor());
        console.log(`\n${style.green("✔")} ${style.bold("Idea added successfully!")}`);
        console.log(`  ${style.dim("ID   :")} ${style.bold(style.cyan(created.id))}`);
        console.log(`  ${style.dim("Title:")} ${style.bold(created.title)}`);
        console.log(`  ${style.dim("Start:")} ${style.yellow(`/feature ${created.id}`)} or ${style.yellow(`/discovery ${created.id}`)}`);
      }
      return;
    }

    const ideas = await readIdeas(targetDir);
    console.log(
      options.json
        ? JSON.stringify(ideas, null, 2)
        : formatIdeasHuman(ideas, { color: shouldUseColor() })
    );
    return;
  }

  if (options.command === "findings") {
    if (options.subcommandAction === "add") {
      const title = options.subcommandArg || "";
      if (!title.trim()) {
        throw new Error('Finding title is required. Example: nexus-devflow findings add "Hardcoded secret" --severity P0');
      }
      const result = await addFinding(targetDir, title, {
        id: options.findingId,
        severity: options.findingSeverity,
        status: options.findingStatus,
        location: options.findingLocation,
        impact: options.findingImpact,
        remediation: options.findingRemediation
      });
      if (options.json) {
        console.log(JSON.stringify(result, null, 2));
      } else {
        const style = createStyle(shouldUseColor());
        console.log(`\n${style.green("✔")} ${style.bold("Finding recorded successfully!")}`);
        console.log(`  ${style.dim("ID      :")} ${style.bold(style.cyan(result.finding?.id || ""))}`);
        const sev = result.finding?.severity || "P2";
        const isBlocker = sev === "P0" || sev === "P1";
        console.log(`  ${style.dim("Severity:")} ${style.bold(isBlocker ? style.red(`[${sev}]`) : style.yellow(`[${sev}]`))}`);
        console.log(`  ${style.dim("Status  :")} ${style.yellow(result.finding?.status || "")}`);
        console.log(`  ${style.dim("Title   :")} ${style.bold(result.finding?.title || "")}`);
        console.log(`  ${style.dim("File    :")} ${style.dim(result.filePath)}`);
      }
      return;
    }

    if (options.subcommandAction === "resolve") {
      const findingId = options.subcommandArg || "";
      if (!findingId.trim()) {
        throw new Error("Finding ID is required. Example: nexus-devflow findings resolve FIND-001");
      }
      const statusToSet: FindingStatus = options.findingStatus || "closed";
      const result = await resolveFinding(targetDir, findingId, statusToSet);
      if (options.json) {
        console.log(JSON.stringify(result, null, 2));
      } else {
        const style = createStyle(shouldUseColor());
        if (result.success) {
          console.log(`\n${style.green("✔")} ${style.bold(result.message)}`);
        } else {
          console.error(`\n${style.red("✖")} ${style.bold(result.message)}`);
          process.exitCode = 1;
        }
      }
      return;
    }

    const findings = await readFindings(targetDir);
    console.log(
      options.json
        ? JSON.stringify(findings, null, 2)
        : formatFindingsHuman(findings, {
          blockersOnly: options.blockersOnly,
          color: shouldUseColor()
        })
    );
    return;
  }

  if (options.command === "doctor") {
    const report = await runDoctor(targetDir, {
      fix: options.fix,
      color: shouldUseColor()
    });
    console.log(
      options.json
        ? JSON.stringify(report, null, 2)
        : formatDoctorHuman(report, { color: shouldUseColor() })
    );
    return;
  }

  if (options.command === "archive") {
    const history = await readHistory(targetDir);
    console.log(
      options.json
        ? JSON.stringify(history, null, 2)
        : formatHistoryHuman(history, {
          statsOnly: options.statsOnly,
          color: shouldUseColor()
        })
    );
    return;
  }

  if (options.command === "uninstall" || options.command === "eject") {
    const spinner = createSpinner("Analyzing DevFlow footprint...").start();
    const prepared = await prepareUninstall({
      targetDir,
      keepHistory: options.keepHistory
    });
    spinner.stop();

    if (options.json) {
      if (options.dryRun) {
        console.log(JSON.stringify({ dryRun: true, ...prepared }, null, 2));
      } else {
        const result = await applyUninstall(prepared);
        console.log(JSON.stringify(result, null, 2));
      }
      return;
    }

    printUninstallPlan(prepared);

    if (prepared.itemsToDelete.length === 0) {
      const style = createStyle();
      console.log(`\n${style.dim("No DevFlow files or directories found in target project.")}`);
      return;
    }

    if (options.dryRun) {
      const style = createStyle();
      console.log(`\n${style.yellow("[Dry-run] No files were removed.")}`);
      return;
    }

    const proceed = options.yes || options.force || (await confirmUninstall(prepared, options));
    if (!proceed) {
      console.log("Uninstall cancelled.");
      return;
    }

    spinner.start("Removing DevFlow files and adapters...");
    const result = await applyUninstall(prepared);
    spinner.succeed("Nexus-DevFlow has been completely removed.");
    printUninstallSuccess(result);
    return;
  }

  if (!fsSync.existsSync(templateRoot)) {
    throw new Error(
      "Installer template is missing. Run `npm run prepare-template` before local testing."
    );
  }

  const version = readPackageVersion();

  if (options.command === "update") {
    const style = createStyle();
    // This compares the shipped template with the project on disk. It never
    // reaches the network, so the spinner must not claim it checks for updates.
    const spinner = createSpinner("Comparing the local template with your project...").start();
    const prepared = await prepareUpdate({
      targetDir,
      templateRoot,
      version,
      adapter: options.adapter,
      role: options.role
    });
    spinner.stop();

    printUpdatePlan(prepared);

    if (options.dryRun) {
      return;
    }

    const replaceConflicts =
      options.force || (await confirmUpdateConflicts(prepared, options));

    console.log(renderStepHeader(2, 3, "⚡", "Applying Nexus-DevFlow updates...", style));
    spinner.start("Applying DevFlow updates...");
    const result = await applyPreparedUpdate(prepared, { replaceConflicts });

    if (options.role === "sa" || options.role === "full") {
      await fs.mkdir(path.join(targetDir, "devflow", "inbox"), { recursive: true });
      await fs.mkdir(path.join(targetDir, "devflow", "analysis"), { recursive: true });
      await fs.mkdir(path.join(targetDir, "devflow", "blueprints"), { recursive: true });
    }

    try {
      const configPath = path.join(targetDir, "devflow", "config.json");
      if (fsSync.existsSync(configPath)) {
        const raw = await fs.readFile(configPath, "utf8");
        const cfg = JSON.parse(raw);
        if (cfg && cfg.workflow && cfg.workflow.role !== options.role) {
          cfg.workflow.role = options.role;
          await fs.writeFile(configPath, `${JSON.stringify(cfg, null, 2)}\n`, "utf8");
        }
      }
    } catch {
      // ignore
    }

    spinner.succeed("Nexus-DevFlow update successfully applied!");
    await handleExtrasSkillsSetup(targetDir, options, style, true);
    printUpdateSuccess(prepared, result);
    return;
  }

  const style = createStyle();
  const spinner = createSpinner("Analyzing target project...").start();
  const prepared = await prepareUpdate({
    targetDir,
    templateRoot,
    version,
    adapter: options.adapter,
    role: options.role
  });
  await validateInstallDestinations(prepared.templateFiles, targetDir);
  spinner.stop();

  printInstallPlan(prepared, options.role);

  if (options.dryRun) {
    return;
  }

  if (prepared.conflictList.length > 0 && !options.force) {
    const proceed = await confirmInstallConflicts(prepared, options);
    if (!proceed) {
      console.log("Install cancelled.");
      return;
    }
  }

  console.log(renderStepHeader(2, 3, "⚡", "Installing Nexus-DevFlow overlay...", style));
  spinner.start("Installing Nexus-DevFlow overlay...");
  const result = await applyPreparedUpdate(prepared, {
    replaceConflicts: options.force || prepared.conflictList.length > 0
  });

  if (options.role === "sa" || options.role === "full") {
    await fs.mkdir(path.join(targetDir, "devflow", "inbox"), { recursive: true });
    await fs.mkdir(path.join(targetDir, "devflow", "analysis"), { recursive: true });
    await fs.mkdir(path.join(targetDir, "devflow", "blueprints"), { recursive: true });
  }

  try {
    const configPath = path.join(targetDir, "devflow", "config.json");
    if (fsSync.existsSync(configPath)) {
      const raw = await fs.readFile(configPath, "utf8");
      const cfg = JSON.parse(raw);
      if (cfg && cfg.workflow && cfg.workflow.role !== options.role) {
        cfg.workflow.role = options.role;
        await fs.writeFile(configPath, `${JSON.stringify(cfg, null, 2)}\n`, "utf8");
      }
    }
  } catch {
    // ignore
  }

  spinner.succeed("Nexus-DevFlow overlay successfully installed!");

  await handleExtrasSkillsSetup(targetDir, options, style, false);
  printInstallSuccess(targetDir, result);
}

function parseArgs(args: readonly string[]): CliOptions {
  let command: CliOptions["command"] = "install";
  let subcommandAction: CliOptions["subcommandAction"];
  let subcommandArg: string | undefined;
  let hookType: GitHookType | undefined;
  let ideaTitle: string | undefined;
  let findingStatus: FindingStatus | undefined;
  let findingSeverity: FindingSeverity | undefined;
  let findingId: string | undefined;
  let findingLocation: string | undefined;
  let findingImpact: string | undefined;
  let findingRemediation: string | undefined;
  let blockersOnly = false;
  let fix = false;
  let statsOnly = false;
  let strict = false;
  let target: string | null = null;
  let adapter = "both";
  let role: DevFlowRole = "full";
  let force = false;
  let dryRun = false;
  let help = false;
  let json = false;
  let version = false;
  let yes = false;
  let keepHistory = false;
  let runId: string | undefined;
  let baseRef: string | undefined;
  let tryGuideFile: string | undefined;
  let evidenceCommand: string | undefined;
  let evidenceOutcome: "pass" | "fail" | "incomplete" = "pass";
  const evidenceCriteria: string[] = [];
  const evidenceArtifacts: string[] = [];
  let idSlug: string | undefined;
  let idBuildAttempt: number | undefined;
  let idIntent: "feature_spec" | "implement" = "implement";
  let allowDefaultBranch = false;

  const positional: string[] = [];

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];

    if (arg === "--help" || arg === "-h") {
      help = true;
      continue;
    }

    if (arg === "--version" || arg === "-v") {
      version = true;
      continue;
    }

    if (arg === "--json") {
      json = true;
      continue;
    }

    if (arg === "--force" || arg === "-f") {
      force = true;
      continue;
    }

    if (arg === "--dry-run") {
      dryRun = true;
      continue;
    }

    if (arg === "-y" || arg === "--yes") {
      yes = true;
      continue;
    }

    if (arg === "--keep-history") {
      keepHistory = true;
      continue;
    }

    if (arg === "--blockers") {
      blockersOnly = true;
      continue;
    }

    if (arg === "--fix") {
      fix = true;
      continue;
    }

    if (arg === "--stats") {
      statsOnly = true;
      continue;
    }

    if (arg === "--strict") {
      strict = true;
      continue;
    }

    if (arg === "--allow-default-branch") {
      allowDefaultBranch = true;
      continue;
    }

    if (arg === "--run-id") {
      const next = args[++i];
      if (!next) throw new Error(`${arg} requires a run ID`);
      runId = next;
      continue;
    }

    if (arg.startsWith("--run-id=")) {
      runId = arg.slice("--run-id=".length);
      continue;
    }

    if (arg === "--base-ref") {
      const next = args[++i];
      if (!next) throw new Error(`${arg} requires a branch or ref name`);
      baseRef = next;
      continue;
    }

    if (arg.startsWith("--base-ref=")) {
      baseRef = arg.slice("--base-ref=".length);
      continue;
    }

    if (arg === "--try-guide-file") {
      const next = args[++i];
      if (!next) throw new Error(`${arg} requires a file path`);
      tryGuideFile = next;
      continue;
    }

    if (arg.startsWith("--try-guide-file=")) {
      tryGuideFile = arg.slice("--try-guide-file=".length);
      continue;
    }

    if (arg === "--command") {
      const next = args[++i];
      if (!next) throw new Error(`${arg} requires the exact check command string`);
      evidenceCommand = next;
      continue;
    }

    if (arg.startsWith("--command=")) {
      evidenceCommand = arg.slice("--command=".length);
      continue;
    }

    if (arg === "--outcome") {
      const next = (args[++i] || "").toLowerCase();
      if (next !== "pass" && next !== "fail" && next !== "incomplete") {
        throw new Error(`--outcome must be pass, fail, or incomplete (got "${next}")`);
      }
      evidenceOutcome = next;
      continue;
    }

    if (arg.startsWith("--outcome=")) {
      const next = arg.slice("--outcome=".length).toLowerCase();
      if (next !== "pass" && next !== "fail" && next !== "incomplete") {
        throw new Error(`--outcome must be pass, fail, or incomplete (got "${next}")`);
      }
      evidenceOutcome = next;
      continue;
    }

    if (arg === "--criteria") {
      const next = args[++i];
      if (!next) throw new Error(`${arg} requires a criterion or comma-separated criteria`);
      evidenceCriteria.push(...next.split(",").map((c) => c.trim()).filter(Boolean));
      continue;
    }

    if (arg.startsWith("--criteria=")) {
      evidenceCriteria.push(
        ...arg
          .slice("--criteria=".length)
          .split(",")
          .map((c) => c.trim())
          .filter(Boolean)
      );
      continue;
    }

    if (arg === "--artifact") {
      const next = args[++i];
      if (!next) throw new Error(`${arg} requires a proof file path`);
      evidenceArtifacts.push(next);
      continue;
    }

    if (arg.startsWith("--artifact=")) {
      evidenceArtifacts.push(arg.slice("--artifact=".length));
      continue;
    }

    if (arg === "--slug") {
      const next = args[++i];
      if (!next) throw new Error(`${arg} requires a slug, e.g. --slug greet-function`);
      idSlug = next;
      continue;
    }

    if (arg.startsWith("--slug=")) {
      idSlug = arg.slice("--slug=".length);
      continue;
    }

    if (arg === "--build") {
      const next = args[++i];
      const parsed = Number(next);
      if (!Number.isInteger(parsed) || parsed < 1) {
        throw new Error(`--build must be a positive integer (got "${next}")`);
      }
      idBuildAttempt = parsed;
      continue;
    }

    if (arg.startsWith("--build=")) {
      const raw = arg.slice("--build=".length);
      const parsed = Number(raw);
      if (!Number.isInteger(parsed) || parsed < 1) {
        throw new Error(`--build must be a positive integer (got "${raw}")`);
      }
      idBuildAttempt = parsed;
      continue;
    }

    if (arg === "--intent") {
      const next = (args[++i] || "").toLowerCase();
      if (next !== "feature_spec" && next !== "implement") {
        throw new Error(`--intent must be feature_spec or implement (got "${next}")`);
      }
      idIntent = next;
      continue;
    }

    if (arg.startsWith("--intent=")) {
      const next = arg.slice("--intent=".length).toLowerCase();
      if (next !== "feature_spec" && next !== "implement") {
        throw new Error(`--intent must be feature_spec or implement (got "${next}")`);
      }
      idIntent = next;
      continue;
    }

    if (arg === "--title") {
      const next = args[++i];
      if (!next) {
        throw new Error(`${arg} requires a title string`);
      }
      ideaTitle = next;
      continue;
    }

    if (arg.startsWith("--title=")) {
      ideaTitle = arg.slice("--title=".length);
      continue;
    }

    if (arg === "--status") {
      const next = args[++i];
      if (!next) {
        throw new Error(`${arg} requires a status string (e.g. closed, accepted, invalid)`);
      }
      findingStatus = next.toLowerCase() as FindingStatus;
      continue;
    }

    if (arg.startsWith("--status=")) {
      findingStatus = arg.slice("--status=".length).toLowerCase() as FindingStatus;
      continue;
    }

    if (arg === "--severity" || arg === "-s") {
      const next = args[++i];
      if (!next) {
        throw new Error(`${arg} requires a severity level (P0, P1, P2, P3)`);
      }
      const sev = next.toUpperCase() as FindingSeverity;
      if (sev !== "P0" && sev !== "P1" && sev !== "P2" && sev !== "P3") {
        throw new Error(`Invalid severity "${next}". Expected one of: P0, P1, P2, P3`);
      }
      findingSeverity = sev;
      continue;
    }

    if (arg.startsWith("--severity=")) {
      const sev = arg.slice("--severity=".length).toUpperCase() as FindingSeverity;
      if (sev !== "P0" && sev !== "P1" && sev !== "P2" && sev !== "P3") {
        throw new Error(`Invalid severity "${sev}". Expected one of: P0, P1, P2, P3`);
      }
      findingSeverity = sev;
      continue;
    }

    if (arg === "--id") {
      const next = args[++i];
      if (!next) throw new Error(`${arg} requires an ID string`);
      findingId = next;
      continue;
    }

    if (arg.startsWith("--id=")) {
      findingId = arg.slice("--id=".length);
      continue;
    }

    if (arg === "--location") {
      const next = args[++i];
      if (!next) throw new Error(`${arg} requires a location string`);
      findingLocation = next;
      continue;
    }

    if (arg.startsWith("--location=")) {
      findingLocation = arg.slice("--location=".length);
      continue;
    }

    if (arg === "--impact") {
      const next = args[++i];
      if (!next) throw new Error(`${arg} requires an impact string`);
      findingImpact = next;
      continue;
    }

    if (arg.startsWith("--impact=")) {
      findingImpact = arg.slice("--impact=".length);
      continue;
    }

    if (arg === "--remediation") {
      const next = args[++i];
      if (!next) throw new Error(`${arg} requires a remediation string`);
      findingRemediation = next;
      continue;
    }

    if (arg.startsWith("--remediation=")) {
      findingRemediation = arg.slice("--remediation=".length);
      continue;
    }

    if (arg === "--target" || arg === "-t") {
      const next = args[++i];
      if (!next) {
        throw new Error(`${arg} requires a path`);
      }
      target = next;
      continue;
    }

    if (arg.startsWith("--target=")) {
      target = arg.slice("--target=".length);
      continue;
    }

    if (arg === "--adapter") {
      adapter = parseAdapterFlagValue(args[++i]);
      continue;
    }

    if (arg.startsWith("--adapter=")) {
      adapter = parseAdapterFlagValue(arg.slice("--adapter=".length));
      continue;
    }

    if (arg === "--codex") {
      adapter = "codex";
      continue;
    }

    if (arg === "--claude") {
      adapter = "claude";
      continue;
    }

    if (arg === "--copilot") {
      adapter = "copilot";
      continue;
    }

    if (arg === "--antigravity") {
      adapter = "antigravity";
      continue;
    }

    if (arg === "--opencode") {
      adapter = "opencode";
      continue;
    }

    if (arg === "--grok" || arg === "--cursor") {
      adapter = "grok";
      continue;
    }

    if (arg === "--role") {
      const value = args[++i];
      if (!value || !roleChoices.has(value.toLowerCase())) {
        throw new Error(
          `Invalid --role value "${value}". Expected one of: dev, sa, full`
        );
      }
      role = value.toLowerCase() as DevFlowRole;
      continue;
    }

    if (arg.startsWith("--role=")) {
      const value = arg.slice("--role=".length);
      if (!roleChoices.has(value.toLowerCase())) {
        throw new Error(
          `Invalid --role value "${value}". Expected one of: dev, sa, full`
        );
      }
      role = value.toLowerCase() as DevFlowRole;
      continue;
    }

    if (arg === "--recommended" || arg === "--preset=recommended" || (arg === "--preset" && args[i + 1] === "recommended")) {
      throw new Error(
        "Flag `--recommended` has been removed. Run `npx nexus-devflow` for interactive Extras selection or `npx nexus-devflow skill add browseros-neo`."
      );
    }

    if (arg === "--all" || arg === "--both") {
      adapter = "all";
      continue;
    }

    if (arg.startsWith("-")) {
      throw new Error(`Unknown option "${arg}". Use --help to see available options.`);
    }

    positional.push(arg);
  }

  if (positional.length > 0) {
    const first = positional[0].toLowerCase();
    const normalizedCmd = first.replace(/^[/$\\]+/, "");
    const aiSkills = new Set([
      "audit", "autopilot", "browseros-neo", "check", "complete", "debug", "devflow",
      "devflow-help", "devflow-mode",
      "discovery", "explore", "feature", "fix", "idea", "implement",
      "onboard", "overview", "prototype"
    ]);

    if (aiSkills.has(normalizedCmd)) {
      // `idea`, `ideas`, `overview` and `complete` are both an AI skill and a real
      // CLI command (see the dispatch below), so a real invocation must fall
      // through instead of exiting with a "not a terminal CLI command" note.
      const hasRealCliSubcommand =
        (normalizedCmd === "overview" ||
          normalizedCmd === "complete" ||
          normalizedCmd === "idea" ||
          normalizedCmd === "ideas") &&
        positional.length > 1;

      if (!hasRealCliSubcommand) {
        const style = createStyle();
        console.log(`\n${style.yellow("💡 Note:")} "${positional[0]}" is an AI workflow skill, not a terminal CLI command.`);
        console.log(`To use this skill, open your project in an AI-powered assistant (Google Antigravity, Claude Code, Codex, or Grok Build (formerly Cursor)) and prompt:`);
        console.log(`  ${style.cyan(`/${normalizedCmd}`)}${positional.slice(1).length > 0 ? " " + positional.slice(1).join(" ") : ""}\n`);
        if (normalizedCmd === "overview") {
          console.log(`${style.dim("For deterministic overview hash/size CLI helpers, use:")} ${style.brightCyan("npx nexus-devflow overview stamp")} ${style.dim("or")} ${style.brightCyan("overview check")}\n`);
        } else if (normalizedCmd === "complete") {
          console.log(`${style.dim("For deterministic completion archive CLI helpers, use:")} ${style.brightCyan("npx nexus-devflow complete prepare")} ${style.dim("or")} ${style.brightCyan("complete archive")}\n`);
        }
        process.exit(0);
      }
    }

    if (first === "status") {
      command = "status";
      target = positional[1] || target || ".";
    } else if (first === "mcp") {
      command = "mcp";
      target = positional[1] || target || ".";
    } else if (first === "check-gate") {
      command = "check-gate";
      target = positional[1] || target || ".";
    } else if (first === "verify-layers") {
      command = "verify-layers";
      target = positional[1] || target || ".";
    } else if (first === "evidence") {
      command = "evidence";
      const action = (positional[1] || "reuse").toLowerCase();
      if (action !== "record" && action !== "reuse" && action !== "check") {
        throw new Error(
          `Unknown evidence action "${positional[1]}". Use \`evidence record\` or \`evidence reuse\` (alias: check).`
        );
      }
      subcommandAction = action === "record" ? "record" : "reuse";
      target = positional[2] || target || ".";
    } else if (first === "id" || first === "ids") {
      command = "id";
      const action = (positional[1] || "allocate").toLowerCase();
      if (action !== "allocate" && action !== "guard") {
        throw new Error(
          `Unknown id action "${positional[1]}". Use \`id allocate --slug <slug>\` or \`id guard --run-id <id>\`.`
        );
      }
      subcommandAction = action === "guard" ? "check" : "add";
      target = positional[2] || target || ".";
    } else if (first === "hook" || first === "hooks") {
      command = "hook";
      if (positional[1] === "uninstall") {
        subcommandAction = "uninstall";
        target = positional[2] || target || ".";
      } else if (positional[1] === "install") {
        subcommandAction = "install";
        if (positional[2] === "pre-commit" || positional[2] === "pre-push") {
          hookType = positional[2];
          target = positional[3] || target || ".";
        } else {
          target = positional[2] || target || ".";
        }
      } else if (positional[1] === "pre-commit" || positional[1] === "pre-push") {
        subcommandAction = "install";
        hookType = positional[1];
        target = positional[2] || target || ".";
      } else {
        subcommandAction = "install";
        target = positional[1] || target || ".";
      }
    } else if (
      first === "dashboard" ||
      first === "ui" ||
      first === "studio" ||
      first === "slice" ||
      first === "drift" ||
      first === "reconcile" ||
      first === "swarm" ||
      first === "graph"
    ) {
      throw new Error(`Command \`${first}\` has been removed. Use \`nexus-devflow status\` or \`nexus-devflow mcp\` instead.`);
    } else if (first === "update") {
      command = "update";
      target = positional[1] || target || ".";
    } else if (first === "uninstall") {
      command = "uninstall";
      target = positional[1] || target || ".";
    } else if (first === "eject") {
      command = "eject";
      target = positional[1] || target || ".";
    } else if (first === "idea" || first === "ideas") {
      command = first === "idea" ? "idea" : "ideas";
      if (positional[1] === "add") {
        subcommandAction = "add";
        subcommandArg = positional[2];
        target = positional[3] || target || ".";
      } else if (positional[1] === "list") {
        subcommandAction = "list";
        target = positional[2] || target || ".";
      } else if (positional[1] && !positional[1].startsWith("-")) {
        subcommandAction = "add";
        subcommandArg = positional[1];
        target = positional[2] || target || ".";
      } else {
        subcommandAction = "list";
        target = positional[1] || target || ".";
      }
    } else if (first === "findings") {
      command = "findings";
      if (positional[1] === "add") {
        subcommandAction = "add";
        subcommandArg = positional[2];
        target = positional[3] || target || ".";
      } else if (positional[1] === "resolve") {
        subcommandAction = "resolve";
        subcommandArg = positional[2];
        target = positional[3] || target || ".";
      } else if (positional[1] === "list") {
        subcommandAction = "list";
        target = positional[2] || target || ".";
      } else if (positional[1] && !positional[1].startsWith("-")) {
        subcommandAction = "add";
        subcommandArg = positional[1];
        target = positional[2] || target || ".";
      } else {
        subcommandAction = "list";
        target = positional[1] || target || ".";
      }
    } else if (first === "doctor") {
      command = "doctor";
      target = positional[1] || target || ".";
    } else if (first === "overview") {
      const action = positional[1]?.toLowerCase();
      if (action !== "stamp" && action !== "check") {
        throw new Error(`Unknown overview action "${positional[1] ?? ""}". Expected: stamp, check`);
      }
      command = "overview";
      subcommandAction = action;
      target = positional[2] || target || ".";
    } else if (first === "complete") {
      const action = positional[1]?.toLowerCase();
      if (action !== "prepare" && action !== "archive") {
        throw new Error(`Unknown complete action "${positional[1] ?? ""}". Expected: prepare, archive`);
      }
      command = "complete";
      subcommandAction = action;
      const arg2 = positional[2];
      const looksLikePath = Boolean(arg2 && (arg2 === "." || arg2 === ".." || arg2.includes("/") || arg2.includes("\\")));
      if (looksLikePath) {
        target = target || arg2;
      } else if (arg2) {
        if (!runId) runId = arg2;
        target = positional[3] || target || ".";
      } else {
        target = target || ".";
      }
    } else if (first === "archive") {
      command = "archive";
      if (positional[1] === "list") {
        subcommandAction = "list";
        target = positional[2] || target || ".";
      } else if (positional[1] === "stats") {
        subcommandAction = "stats";
        statsOnly = true;
        target = positional[2] || target || ".";
      } else {
        subcommandAction = "list";
        target = positional[1] || target || ".";
      }
    } else if (first === "skill" || first === "skills") {
      command = "skill";
      if (positional[1] === "add" || positional[1] === "install") {
        subcommandAction = "add";
        if (positional[2] === "recommended") {
          throw new Error(
            "Flag `--recommended` has been removed. Run `npx nexus-devflow` for interactive Extras selection or `npx nexus-devflow skill add browseros-neo`."
          );
        }
        subcommandArg = positional[2];
        target = positional[3] || target || ".";
      } else if (
        positional[1] === "add-recommended" ||
        positional[1] === "install-recommended" ||
        positional[1] === "update-recommended" ||
        positional[1] === "upgrade-recommended" ||
        positional[1] === "update" ||
        positional[1] === "upgrade" ||
        positional[1] === "restore"
      ) {
        throw new Error(
          `Command \`skill ${positional[1]}\` has been removed. Use \`npx nexus-devflow update\` for framework updates or \`npx nexus-devflow skill add browseros-neo\` for bundled extras.`
        );
      } else if (positional[1] === "remove" || positional[1] === "uninstall" || positional[1] === "rm") {
        subcommandAction = "remove";
        subcommandArg = positional[2];
        target = positional[3] || target || ".";
      } else if (positional[1] === "sync") {
        subcommandAction = "sync";
        target = positional[2] || target || ".";
      } else if (positional[1] === "list" || positional[1] === "ls") {
        subcommandAction = "list";
        target = positional[2] || target || ".";
      } else if (positional[1] && !positional[1].startsWith("-")) {
        if (positional[1] === "recommended") {
          throw new Error(
            "Flag `--recommended` has been removed. Run `npx nexus-devflow` for interactive Extras selection or `npx nexus-devflow skill add browseros-neo`."
          );
        }
        subcommandAction = "add";
        subcommandArg = positional[1];
        target = positional[2] || target || ".";
      } else {
        subcommandAction = "list";
        target = positional[1] || target || ".";
      }
    } else if (first === "install") {
      command = "install";
      target = positional[1] || target || ".";
    } else {
      // A misspelled command used to be treated as the target directory, so
      // `npx nexus-devflow featre` installed 122 files into ./featre and exited 0.
      // Catch near-misses and say what was probably meant; an intentional
      // directory name keeps working because it is not near any command.
      const nearMiss = findNearMissCommand(first);
      if (nearMiss) {
        throw new Error(
          `Unknown command "${positional[0]}". Did you mean "${nearMiss}"? ` +
            `To install into a directory instead, pass --target <dir>.`
        );
      }
      target = positional[0];
    }
  }

  return {
    command,
    subcommandAction,
    subcommandArg,
    hookType,
    evidenceCommand,
    evidenceOutcome,
    evidenceCriteria,
    evidenceArtifacts,
    idSlug,
    idBuildAttempt,
    idIntent,
    ideaTitle,
    findingStatus,
    findingSeverity,
    findingId,
    findingLocation,
    findingImpact,
    findingRemediation,
    blockersOnly,
    fix,
    statsOnly,
    strict,
    target,
    adapter,
    role,
    force,
    dryRun,
    help,
    json,
    version,
    yes,
    keepHistory,
    runId,
    baseRef,
    tryGuideFile,
    allowDefaultBranch
  };
}

function readPackageVersion(): string {
  const pkgPath = path.join(packageRoot, "package.json");
  const content = fsSync.readFileSync(pkgPath, "utf8");
  return (JSON.parse(content) as { version: string }).version;
}

/** Levenshtein distance, used only for short command names. */
function editDistance(a: string, b: string): number {
  const rows = a.length + 1;
  const cols = b.length + 1;
  const grid: number[][] = Array.from({ length: rows }, () => new Array<number>(cols).fill(0));
  for (let i = 0; i < rows; i += 1) grid[i][0] = i;
  for (let j = 0; j < cols; j += 1) grid[0][j] = j;
  for (let i = 1; i < rows; i += 1) {
    for (let j = 1; j < cols; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      grid[i][j] = Math.min(
        grid[i - 1][j] + 1,
        grid[i][j - 1] + 1,
        grid[i - 1][j - 1] + cost
      );
    }
  }
  return grid[rows - 1][cols - 1];
}

/**
 * The command a mistyped word most likely meant, or null when nothing is close.
 *
 * Deliberately conservative: a word must be at least four characters and within
 * two edits of a real command. That keeps a genuine target directory such as
 * `my-app` working as a positional argument.
 */
function findNearMissCommand(word: string): string | null {
  const candidates = [
    "install", "status", "update", "uninstall", "eject", "idea", "ideas",
    "findings", "doctor", "overview", "complete", "archive", "check-gate",
    "verify-layers", "evidence", "hook", "mcp", "skill", "skills",
    "feature", "fix", "implement", "check", "audit", "onboard", "discover",
    "discovery", "explore", "prototype", "devflow-mode", "devflow-help"
  ];
  if (word.length < 4) return null;

  let best: { command: string; distance: number } | null = null;
  for (const candidate of candidates) {
    const distance = editDistance(word, candidate);
    if (distance <= 2 && (!best || distance < best.distance)) {
      best = { command: candidate, distance };
    }
  }
  return best ? best.command : null;
}

function printHelp(): void {
  const style = createStyle();
  console.log(`
${style.bold(style.cyan("Nexus-DevFlow CLI"))} ${style.bold(`v${readPackageVersion()}`)}
${style.dim("Terminal CLI for setup and status. Run /onboard, /feature, /implement, /check, and /complete inside your AI chat.")}

${style.bold("Quick Start & Everyday Commands:")}
  ${style.cyan("npx @jakkrichm/create-nexus-devflow")} [target-dir] [options]
  ${style.brightCyan("status")} [target-dir] [--json]               Show project overview, active run, blockers, and next action
  ${style.brightCyan("doctor")} [target-dir] [--fix] [--json]       Inspect workspace health and repair missing files
  ${style.brightCyan("idea")} add "<text>" [--title "<title>"]      Add an idea to devflow/ideas.md (list with: ideas [--json])
  ${style.brightCyan("findings")} [list|--blockers] [--json]        Inspect findings ledger (add / resolve <ID> [--status ...])
  ${style.brightCyan("update")} [target-dir] [--dry-run]            Update managed framework files without overwriting user edits
  ${style.brightCyan("uninstall, eject")} [target-dir] [options]    Remove DevFlow files and adapters (--keep-history)

${style.bold("Advanced, CI & AI Tooling Commands:")}
  ${style.brightCyan("check-gate")} [--strict] [--json]             CI/CD quality gate check (exits 0 or 1)
  ${style.brightCyan("verify-layers")} [target-dir] [--dry-run] [--json] 3-layer code check (lint -> tests -> TLA+/Lean)
  ${style.brightCyan("evidence")} record|reuse [dir] [--command <cmd>] Per-commit Evidence Packet record / reuse check
  ${style.dim("  record saves a result you verified yourself; it never runs the command.")}
  ${style.dim("  Run the check first, then record it: npm test && npx nexus-devflow evidence record \\")}
  ${style.dim("    --command \"npm test\" --outcome pass --artifact devflow/reports/<run>/test.log")}
  ${style.brightCyan("id")} allocate --slug <slug> [--build <N>]   Reserve the next running ID and create its workspace
  ${style.brightCyan("overview")} stamp|check [dir] [--dry-run]     Stamp devflow:source-hash or verify <20KB freshness
  ${style.brightCyan("complete")} prepare|archive [id] [dir]        Prepare completion metadata or write exclusive archive
  ${style.brightCyan("hook")} install|uninstall [pre-commit|pre-push]  Manage local Git gatekeeper hooks
  ${style.brightCyan("skill")} [list|add|remove|sync]               Manage bundled extras & adapter sync
  ${style.brightCyan("archive")} [list|stats] [--json]              Inspect completed runs in devflow/history/
  ${style.brightCyan("mcp")} [target-dir]                           Run MCP JSON-RPC stdio server for AI agents

${style.bold("Common Options:")}
  ${style.cyan("--adapter <name>")}   Target adapters: codex, antigravity, claude, copilot, opencode, grok, cursor (alias for grok), both, all
  ${style.cyan("--role <role>")}      Workspace profile: full (default), dev, sa
  ${style.cyan("--dry-run")}          Preview install, update, or uninstall without modifying disk
  ${style.cyan("-y, --yes")}          Accept interactive prompts automatically
  ${style.cyan("-f, --force")}        Overwrite conflicting files or force uninstall without prompting
  ${style.cyan("--target, -t")}       Target project directory
  ${style.cyan("--json")}             Output structured JSON
  ${style.cyan("--version, -v")}      Show version number
  ${style.cyan("--help, -h")}         Show help screen

${style.bold("Command-Specific Options:")}
  ${style.cyan("--strict")}           Strict check-gate mode (fails unverified active runs)
  ${style.cyan("--command <cmd>")}    Exact check command for evidence record/reuse (e.g. "npm test")
  ${style.cyan("--outcome <state>")}  Evidence outcome you observed: pass, fail, or incomplete (ask: pass is assumed)
  ${style.cyan("--criteria <list>")}  Comma-separated done-when criteria covered by the check
  ${style.cyan("--artifact <path>")}  Proof file to store in devflow/reports/{slug}/ (repeatable; files outside the project are copied in)
  ${style.cyan("--fix")}              Repair missing workspace files (doctor)
  ${style.cyan("--title <text>")}     Custom title for idea add
  ${style.cyan("--severity, -s")}     Finding severity: P0, P1, P2, P3 (default: P2)
  ${style.cyan("--status <name>")}    Status when resolving a finding (default: closed)
  ${style.cyan("--location <path>")}  Source file and line for findings add
  ${style.cyan("--blockers")}         Filter findings to active P0/P1 blockers
  ${style.cyan("--stats")}            Show archive summary statistics only
  ${style.cyan("--keep-history")}     Preserve devflow/history/ during uninstall
`);
}

export interface ExtrasSetupIoOptions {
  input?: NodeJS.ReadableStream;
  stream?: NodeJS.WriteStream;
  isInteractive?: boolean;
  extrasRoot?: string;
}

function isExtraSkillInstalled(targetDir: string, skillName: string): boolean {
  return (
    fsSync.existsSync(path.join(targetDir, ".agents", "skills", skillName, "SKILL.md")) ||
    fsSync.existsSync(path.join(targetDir, ".claude", "skills", skillName, "SKILL.md"))
  );
}

async function handleExtrasSkillsSetup(
  targetDir: string,
  options: Pick<CliOptions, "json" | "dryRun" | "yes" | "force">,
  style: ReturnType<typeof createStyle>,
  isUpdate: boolean,
  io: ExtrasSetupIoOptions = {}
): Promise<string[]> {
  if (options.json || options.dryRun || options.yes) return [];

  const isInteractive = io.isInteractive ?? Boolean(process.stdin.isTTY && !process.env.CI);
  if (!isInteractive) {
    return [];
  }

  const out = io.stream || process.stdout;
  out.write(`${renderStepHeader(3, 3, "🧩", "Configuring Extras Skills...", style)}\n`);

  const catalog = getExtrasSkillCatalog();
  const choices = catalog.map((item) => {
    const installed = isExtraSkillInstalled(targetDir, item.name);
    return {
      label: item.name,
      value: item.name,
      description: item.description.replace(/^\[devflow\]\s*/i, ""),
      checked: isUpdate ? installed : false,
      badge: installed ? "installed" : undefined
    };
  });

  const actionText = isUpdate ? "install/update" : "install";
  const selected = await promptCheckbox(`Select extras skills to ${actionText}:`, {
    choices,
    input: io.input,
    stream: out,
    style,
    isInteractive
  });

  if (selected.length === 0) {
    out.write(
      `  ${style.dim("Skipped. You can install extras anytime with:")} ${style.brightCyan("npx nexus-devflow skill add <name>")}\n`
    );
    return [];
  }

  const spinner = createSpinner(
    `${isUpdate ? "Updating/installing" : "Installing"} ${selected.length} extras skill(s)...`,
    { stream: out, enabled: out.isTTY === true && !process.env.CI }
  ).start();

  try {
    const installed = await installExtrasSkills(targetDir, selected, {
      force: options.force ?? true,
      extrasRoot: io.extrasRoot
    });
    const names = installed.map((s) => style.bold(style.cyan(s.name))).join(", ");
    spinner.succeed(`Configured ${installed.length} extras skill(s): ${names}`);
    return installed.map((s) => s.name);
  } catch (err: unknown) {
    spinner.fail(`Could not configure extras skills: ${err instanceof Error ? err.message : String(err)}`);
    return [];
  }
}

function printInstallPlan(prepared: PreparedUpdate, role: DevFlowRole = "dev"): void {
  const style = createStyle();
  const versionTransition = formatVersionTransition(
    prepared.previousManifest?.version,
    prepared.nextManifest.version,
    style
  );

  console.log(
    renderHeaderBox({
      title: `Nexus-DevFlow Installer v${readPackageVersion()}`,
      subtitle: "Enterprise-grade Spec-Driven Multi-Agent Workflow Layer",
      fields: [
        { label: "Target Directory", value: prepared.targetDir },
        { label: "Version Setup", value: versionTransition },
        { label: "Active Adapters", value: prepared.activeAdapters.join(", ") },
        { label: "Role Profile", value: role.toUpperCase() }
      ],
      style
    })
  );

  console.log(renderStepHeader(1, 3, "🔍", "Analyzing workspace footprint...", style));
  console.log(`  ${style.dim("Files to create :")} ${style.bold(style.green(String(prepared.createList.length)))}`);
  console.log(`  ${style.dim("Files to update :")} ${style.bold(String(prepared.updateList.length))}`);
  console.log(`  ${style.dim("Conflicts found :")} ${prepared.conflictList.length > 0 ? style.bold(style.red(String(prepared.conflictList.length))) : style.green("0")}`);

  if (prepared.conflictList.length > 0) {
    console.log(`\n${style.yellow("Conflicting files:")}`);
    for (const conflict of prepared.conflictList) {
      console.log(`  - ${style.yellow(conflict.relativePath)} (${conflict.detail})`);
    }
  }
}

function printUpdatePlan(prepared: PreparedUpdate): void {
  const style = createStyle();
  const versionTransition = formatVersionTransition(
    prepared.previousManifest?.version,
    prepared.nextManifest.version,
    style
  );

  console.log(
    renderHeaderBox({
      title: `Nexus-DevFlow Update Engine (v${readPackageVersion()})`,
      subtitle: "Preserves local customizations and synchronizes core workflow",
      fields: [
        { label: "Target Directory", value: prepared.targetDir },
        { label: "Version Upgrade", value: versionTransition },
        { label: "Active Adapters", value: prepared.activeAdapters.join(", ") }
      ],
      style
    })
  );

  console.log(renderStepHeader(1, 3, "🔍", "Inspecting update plan and file diffs...", style));
  console.log(`  ${style.dim("Files to create :")} ${style.bold(style.green(String(prepared.createList.length)))}`);
  console.log(`  ${style.dim("Files to update :")} ${style.bold(String(prepared.updateList.length))}`);
  console.log(`  ${style.dim("Orphaned files  :")} ${style.bold(String(prepared.orphanedFiles.length))}`);
  console.log(`  ${style.dim("Conflicts found :")} ${prepared.conflictList.length > 0 ? style.bold(style.red(String(prepared.conflictList.length))) : style.green("0")}`);
}

function printUninstallPlan(prepared: PreparedUninstall): void {
  const style = createStyle();
  console.log(`\n${style.bold(style.red("Nexus-DevFlow Clean Eject / Uninstall"))} ${style.bold(`(v${readPackageVersion()})`)}`);
  console.log(`  ${style.dim("Target Directory:")} ${style.bold(prepared.targetDir)}\n`);

  console.log(`  ${style.dim("Items to delete :")} ${style.bold(style.red(String(prepared.itemsToDelete.length)))} (${prepared.totalFiles} files, ${prepared.totalDirectories} directories)`);
  if (prepared.itemsToDelete.length > 0) {
    console.log(`\n${style.yellow("DevFlow Footprint:")}`);
    for (const item of prepared.itemsToDelete) {
      console.log(`  - ${style.dim(item)}`);
    }
  }
}

async function confirmInstallConflicts(prepared: PreparedUpdate, options: CliOptions): Promise<boolean> {
  return promptConfirm(
    `\nOverwrite ${prepared.conflictList.length} conflicting file(s)?`,
    { defaultYes: true, bypass: options.yes || options.force }
  );
}

async function confirmUpdateConflicts(prepared: PreparedUpdate, options: CliOptions): Promise<boolean> {
  return promptConfirm(
    `\nOverwrite ${prepared.conflictList.length} customized file(s) with update?`,
    { defaultYes: true, bypass: options.yes || options.force }
  );
}

async function confirmUninstall(prepared: PreparedUninstall, options: CliOptions): Promise<boolean> {
  return promptConfirm(
    `\nAre you sure you want to completely remove DevFlow from this project?`,
    { defaultYes: true, bypass: options.yes || options.force }
  );
}

function printNextSteps(): void {
  const style = createStyle();
  console.log(`\n${style.bold("Next steps in your AI IDE")} ${style.dim("(Antigravity, Claude Code, Codex, Grok Build (formerly Cursor), etc.):")}`);
  console.log(`  - ${style.cyan("Existing project")} : Run ${style.bold(style.brightCyan("/onboard"))} ${style.dim("(auto-detects brownfield or /onboard --adopt)")} to scan codebase and bootstrap context.`);
  console.log(`  - ${style.cyan("Fresh project")}    : Run ${style.bold(style.brightCyan("/onboard"))} ${style.dim("(or $onboard)")} to configure project baseline.`);
}

function printInstallSuccess(targetDir: string, result: { appliedCount: number }): void {
  const style = createStyle();
  console.log(`  ${style.dim("Applied:")} ${style.bold(style.green(String(result.appliedCount)))} file(s).`);
  printNextSteps();
}

function printUpdateSuccess(prepared: PreparedUpdate, result: { appliedCount: number; removedCount: number }): void {
  const style = createStyle();
  console.log(`  ${style.dim("Applied:")} ${style.bold(style.green(String(result.appliedCount)))} file(s), ${style.dim("removed")} ${style.bold(String(result.removedCount))} orphaned file(s).`);
  printNextSteps();
}

function printUninstallSuccess(result: { deletedCount: number; deletedItems: string[] }): void {
  const style = createStyle();
  console.log(`\n${style.green("✔")} ${style.bold("Nexus-DevFlow has been completely removed from the project.")}`);
  console.log(`  ${style.dim("Deleted")} ${style.bold(String(result.deletedCount))} item(s). No DevFlow traces remain.`);
}

function findPackageRoot(startDir: string): string {
  let current = startDir;

  for (;;) {
    if (fsSync.existsSync(path.join(current, "package.json"))) {
      return current;
    }

    const parent = path.dirname(current);

    if (parent === current) {
      throw new Error(
        `Could not locate the installer package root above ${startDir}.`
      );
    }

    current = parent;
  }
}

function formatMissingTemplateMessage(templateRoot: string): string {
  return `Installer template is missing.
Looked in: ${templateRoot}
This looks like a source checkout, where the template is a build artifact.
Run \`npm run link:local\` from the repository root, or \`npm run prepare-template\` inside the installer package.`;
}

if (
  process.argv[1] &&
  fsSync.realpathSync(process.argv[1]) === fsSync.realpathSync(fileURLToPath(import.meta.url))
) {
  main().catch((err: unknown) => {
    console.error(`\nError: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  });
}

export { findPackageRoot, formatMissingTemplateMessage, handleExtrasSkillsSetup, main, parseArgs };
