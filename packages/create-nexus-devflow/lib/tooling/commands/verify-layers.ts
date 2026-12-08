import fsSync from "node:fs";
import path from "node:path";
import type { ToolCommand, ToolResult, ToolingOptions } from "../types.js";
import { ToolingError } from "../types.js";
import {
  formatCheckPipelineReport,
  runCheckPipeline,
  type CheckPipelineResult
} from "../../check-pipeline.js";

/** The reports ignore shape DevFlow wrote before copied artifacts existed. */
const LEGACY_REPORTS_GITIGNORE = ["*", "!.gitignore", "!.gitkeep", "!*/", "!**/evidence.json"].join("\n");

export const verifyLayersCommand: ToolCommand<CheckPipelineResult> = {
  name: "verify-layers",
  description:
    "Detect project languages and run fail-fast 3-layer verification (lint/typecheck -> tests -> TLA+/Lean formal check)",
  async run(args: string[], options: ToolingOptions = {}): Promise<ToolResult<CheckPipelineResult>> {
    const projectRoot = options.projectRoot ?? options.cwd ?? process.cwd();
    let targetDir = projectRoot;
    let planOnly = false;
    let json = false;
    let files: string[] | undefined;

    for (let i = 0; i < args.length; i += 1) {
      const arg = args[i];
      if ((arg === "--dir" || arg === "--path") && args[i + 1]) {
        targetDir = path.resolve(projectRoot, args[++i]);
      } else if (arg === "--plan" || arg === "--dry-run") {
        planOnly = true;
      } else if (arg === "--json") {
        json = true;
      } else if (arg === "--files" && args[i + 1]) {
        files = args[++i]
          .split(",")
          .map((item) => item.trim())
          .filter(Boolean);
      }
    }

    if (!planOnly && fsSync.existsSync(path.join(targetDir, "devflow"))) {
      const reportsDir = path.join(targetDir, "devflow", "reports");
      fsSync.mkdirSync(reportsDir, { recursive: true });
      const gitignorePath = path.join(reportsDir, ".gitignore");
      // Keep run noise (logs, traces, build output) out of Git, but let the
      // Evidence Packet through: the delivery gate requires `evidence.json`,
      // and an ignored packet does not survive a clone. Copied proof artifacts
      // under `artifacts/` must travel too, or a packet written from a path
      // outside the repo points at a file the clone never has.
      const contents = [
        "*",
        "!.gitignore",
        "!.gitkeep",
        "!*/",
        "!**/evidence.json",
        "!**/artifacts/",
        "!**/artifacts/**",
        ""
      ].join("\n");
      if (!fsSync.existsSync(gitignorePath)) {
        fsSync.writeFileSync(gitignorePath, contents, "utf8");
      } else {
        const existing = fsSync.readFileSync(gitignorePath, "utf8").trim();
        // Repair only the shapes DevFlow itself wrote earlier, so a project's own
        // rules are never overwritten. The 5-line shape predates the copied
        // artifact rules and would hide them after a clone.
        const legacyShapes = ["*", LEGACY_REPORTS_GITIGNORE];
        if (legacyShapes.includes(existing)) {
          fsSync.writeFileSync(gitignorePath, contents, "utf8");
        }
      }
    }

    const result = runCheckPipeline(targetDir, { files, planOnly });
    const message = json ? JSON.stringify(result, null, 2) : formatCheckPipelineReport(result);

    if (!result.passed) {
      throw new ToolingError(message, 1);
    }

    return {
      ok: true,
      message,
      data: result
    };
  }
};
