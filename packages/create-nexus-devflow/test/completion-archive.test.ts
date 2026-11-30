import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { main, parseArgs } from "../bin/create-nexus-devflow.js";
import {
  buildCompletionArchiveBuffer,
  executeCompletionArchive,
  prepareCompletionArchive
} from "../lib/completion-archive.js";

function runGit(cwd: string, args: string[]): string {
  return execFileSync("git", args, {
    cwd,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"]
  }).trim();
}

async function initTempFeatureRepo(options: {
  branch?: string;
  specContent?: string | Buffer;
  includeFindings?: string | null;
  includeReview?: string | null;
} = {}): Promise<{ dir: string; runId: string }> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "nexus-complete-archive-"));
  const runId = "042-sample-feature";
  const branch = options.branch ?? `feature/${runId}`;

  runGit(dir, ["init", "-b", "main"]);
  runGit(dir, ["config", "user.name", "Test User"]);
  runGit(dir, ["config", "user.email", "test@example.com"]);
  runGit(dir, ["config", "core.autocrlf", "false"]);

  await fs.mkdir(path.join(dir, "devflow", "context", runId), { recursive: true });
  await fs.mkdir(path.join(dir, "devflow", "history", "features"), { recursive: true });
  await fs.mkdir(path.join(dir, "devflow", "history", "fixes"), { recursive: true });
  await fs.mkdir(path.join(dir, "devflow", "history", "rollbacks"), { recursive: true });
  await fs.writeFile(path.join(dir, ".gitignore"), "devflow/.state/\n*.log\n", "utf8");
  await fs.writeFile(path.join(dir, "README.md"), "# Sample\n", "utf8");
  runGit(dir, ["add", ".gitignore", "README.md"]);
  runGit(dir, ["commit", "-m", "chore: initial commit"]);

  if (branch !== "main") {
    runGit(dir, ["checkout", "-b", branch]);
  }

  await fs.writeFile(path.join(dir, "app.ts"), "export const answer = 42;\n", "utf8");
  runGit(dir, ["add", "app.ts"]);
  runGit(dir, ["commit", "-m", "feat: add answer"]);

  const specBuf = options.specContent ?? Buffer.from(
    "# Feature: [042-sample-feature] Sample Feature\n\n**From build-plan:** feature 42\n**Build attempt:** 1\n**Status:** verified\n\n- [x] Done\n",
    "utf8"
  );
  await fs.writeFile(path.join(dir, "devflow", "context", runId, "spec.md"), specBuf);

  if (options.includeFindings !== null) {
    await fs.writeFile(
      path.join(dir, "devflow", "context", runId, "findings.md"),
      options.includeFindings ?? "# Findings Ledger\n\n_No active findings recorded._\n",
      "utf8"
    );
  }
  if (options.includeReview) {
    await fs.writeFile(
      path.join(dir, "devflow", "context", runId, "review.md"),
      options.includeReview,
      "utf8"
    );
  }

  return { dir, runId };
}

test("prepareCompletionArchive computes exact CRLF specBytes/specSha256, temp-index sourceTree, and absentOptional", async () => {
  const rawCrlfSpec = Buffer.from(
    "# Feature: [042-sample-feature] Sample\r\n\r\n**From build-plan:** feature 42\r\n**Build attempt:** 1\r\n**Status:** verified\r\n",
    "utf8"
  );
  const { dir, runId } = await initTempFeatureRepo({
    specContent: rawCrlfSpec,
    includeFindings: "# Findings\n\n_No active findings._\n",
    includeReview: null
  });

  try {
    // Create an untracked source file AND an ignored file
    await fs.writeFile(path.join(dir, "extra.ts"), "export const extra = true;\n", "utf8");
    await fs.mkdir(path.join(dir, "devflow", ".state"), { recursive: true });
    await fs.writeFile(path.join(dir, "devflow", ".state", "run.json"), "{\"status\":\"running\"}\n", "utf8");
    await fs.writeFile(path.join(dir, "debug.log"), "ignored log\n", "utf8");

    const stagedBefore = runGit(dir, ["diff", "--cached", "--name-only"]);
    assert.equal(stagedBefore, "");

    const prepared = await prepareCompletionArchive(dir, { runId });
    assert.equal(prepared.ok, true);
    assert.equal(prepared.runId, runId);
    assert.equal(prepared.runType, "feature");
    assert.equal(prepared.destinationRelPath, `devflow/history/features/${runId}.md`);
    assert.equal(prepared.archiveExists, false);
    assert.ok(prepared.annotation);
    assert.equal(prepared.annotation.schemaVersion, 1);
    assert.equal(prepared.annotation.specBytes, rawCrlfSpec.length);
    assert.equal(
      prepared.annotation.specSha256,
      createHash("sha256").update(rawCrlfSpec).digest("hex")
    );
    assert.equal(prepared.annotation.branch, `refs/heads/feature/${runId}`);
    assert.equal(prepared.annotation.baseRef, "refs/heads/main");
    assert.deepEqual(prepared.annotation.absentOptional, [
      `devflow/context/${runId}/review.md`
    ]);

    // Real git index must remain completely untouched
    const stagedAfter = runGit(dir, ["diff", "--cached", "--name-only"]);
    assert.equal(stagedAfter, "");

    // sourceTree includes untracked non-ignored files, excludes ignored files
    const treeFiles = runGit(dir, ["ls-tree", "-r", "--name-only", prepared.annotation.sourceTree]).split(/\r?\n/);
    assert.ok(treeFiles.includes("extra.ts"));
    assert.ok(!treeFiles.includes("debug.log"));
    assert.ok(!treeFiles.includes("devflow/.state/run.json"));
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test("prepareCompletionArchive excludes review.md from absentOptional when present in HEAD, detects Fix/Rollback destinations, and enforces safety guards", async () => {
  const { dir, runId } = await initTempFeatureRepo({
    specContent: "# Fix: [042-sample-feature] Hotfix\n\n**Type:** Fix\n**Status:** verified\n"
  });

  try {
    // Commit review.md in HEAD then remove from working tree -> must NOT appear in absentOptional
    const reviewRel = `devflow/context/${runId}/review.md`;
    await fs.writeFile(path.join(dir, reviewRel), "# Independent Review\n", "utf8");
    runGit(dir, ["add", reviewRel]);
    runGit(dir, ["commit", "-m", "chore: add review"]);
    await fs.rm(path.join(dir, reviewRel));

    const fixPrep = await prepareCompletionArchive(dir, { runId });
    assert.equal(fixPrep.ok, true);
    assert.equal(fixPrep.runType, "fix");
    assert.equal(fixPrep.destinationRelPath, `devflow/history/fixes/${runId}.md`);
    assert.deepEqual(fixPrep.annotation?.absentOptional, []);

    // Rollback type routes to rollbacks/YYYY-MM-DD-{runId}.md
    await fs.writeFile(
      path.join(dir, "devflow", "context", runId, "spec.md"),
      "# Rollback: [042-sample-feature] Revert\n\n**Type:** Rollback\n**Status:** verified\n",
      "utf8"
    );
    const rollbackPrep = await prepareCompletionArchive(dir, { runId, now: new Date("2026-11-30T10:00:00Z") });
    assert.equal(rollbackPrep.ok, true);
    assert.equal(rollbackPrep.runType, "rollback");
    assert.equal(rollbackPrep.destinationRelPath, `devflow/history/rollbacks/2026-11-30-${runId}.md`);

    // Default branch rejection unless allowDefaultBranch
    runGit(dir, ["checkout", "main"]);
    const onMain = await prepareCompletionArchive(dir, { runId });
    assert.equal(onMain.ok, false);
    assert.equal(onMain.code, "on_default_branch");

    // Symlink spec rejection
    runGit(dir, ["checkout", `feature/${runId}`]);
    const outside = path.join(dir, "outside-spec.md");
    await fs.writeFile(outside, "# Outside\n", "utf8");
    await fs.rm(path.join(dir, "devflow", "context", runId, "spec.md"));
    await fs.symlink(outside, path.join(dir, "devflow", "context", runId, "spec.md"));
    const symPrep = await prepareCompletionArchive(dir, { runId });
    assert.equal(symPrep.ok, false);
    assert.equal(symPrep.code, "unsafe_symlink");
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test("executeCompletionArchive writes byte-exact prefix + annotation + sections exclusively, and blocks on P0/P1 findings, stale review, or existing archive", async () => {
  const rawCrlfSpec = Buffer.from(
    "# Feature: [042-sample-feature] Sample\r\n\r\n**From build-plan:** feature 42\r\n**Build attempt:** 1\r\n**Status:** verified\r\n",
    "utf8"
  );
  const { dir, runId } = await initTempFeatureRepo({
    specContent: rawCrlfSpec,
    includeFindings: "# Findings Ledger\n\n### Q-001 [P2] closed - Extracted helper\n- Resolved cleanly.\n"
  });

  try {
    // Commit spec.md as part of the immutable checkpoint before recording passing review
    runGit(dir, ["add", `devflow/context/${runId}/spec.md`]);
    runGit(dir, ["commit", "-m", "chore: checkpoint spec for independent review"]);

    const head = runGit(dir, ["rev-parse", "HEAD"]);
    const baseCommit = runGit(dir, ["rev-parse", "refs/heads/main"]);
    const specSha256 = createHash("sha256").update(rawCrlfSpec).digest("hex");

    const passingReview = [
      "# Independent Review",
      "",
      "**Status:** passed",
      `**Target commit:** ${head}`,
      `**Base commit:** ${baseCommit}`,
      "**Base ref:** main",
      `**Spec hash:** ${specSha256}`,
      "**Prepared by:** codex",
      "**Builder model:** gpt-5",
      "**Requested reviewer:** claude",
      "**Requested model:** claude-sonnet-4",
      "**Requested execution:** automatic",
      "**Requested at:** 2026-11-30T10:00:00Z",
      "**Workflow:** regular",
      "**Check required:** no",
      "**Reviewer adapter:** claude",
      "**Reviewer model:** claude-sonnet-4",
      "**Reviewer context:** fresh subagent",
      "**Actual execution:** automatic",
      "**Reviewed at:** 2026-11-30T10:05:00Z",
      "**Scope:** current",
      "**Lenses:** quality, security, performance, tests",
      "**Verdict:** passed",
      "**Check result:** not-required",
      "",
      "## Commands",
      "- `npm test`: pass",
      "",
      "## Evidence",
      "- All tests passed.",
      "",
      "## Findings",
      "- None",
      "",
      "## Remaining risk",
      "- None identified"
    ].join("\n");
    await fs.writeFile(path.join(dir, "devflow", "context", runId, "review.md"), passingReview, "utf8");

    // 1. Dry-run does not write file
    const dryRes = await executeCompletionArchive(dir, { runId, dryRun: true });
    assert.equal(dryRes.ok, true, dryRes.message);
    assert.equal(dryRes.written, false);
    assert.equal(dryRes.dryRun, true);
    const destAbs = path.join(dir, `devflow/history/features/${runId}.md`);
    await assert.rejects(() => fs.lstat(destAbs), { code: "ENOENT" });

    // 2. Real archive writes exact spec prefix + 2 LF bytes + annotation + Findings + Independent review
    const writeRes = await executeCompletionArchive(dir, { runId });
    assert.equal(writeRes.ok, true);
    assert.equal(writeRes.written, true);
    const archiveBuf = await fs.readFile(destAbs);
    assert.equal(archiveBuf.subarray(0, rawCrlfSpec.length).equals(rawCrlfSpec), true);
    assert.equal(archiveBuf.subarray(rawCrlfSpec.length, rawCrlfSpec.length + 2).toString("utf8"), "\n\n");
    const archiveText = archiveBuf.toString("utf8");
    assert.match(archiveText, /<!-- devflow:completion \{.*"schemaVersion":1.*\} -->/);
    assert.match(archiveText, /## Findings\r?\n\r?\n### Q-001 \[P2\] closed/);
    assert.match(archiveText, /## Independent review\r?\n\r?\n\*\*Status:\*\* passed/);

    // 3. Re-running when archive already exists must fail with archive_exists and never overwrite
    const dupRes = await executeCompletionArchive(dir, { runId });
    assert.equal(dupRes.ok, false);
    assert.equal(dupRes.code, "archive_exists");
    assert.equal(dupRes.written, false);

    // 4. Open/fixed P0/P1 finding blocks archive
    await fs.rm(destAbs);
    await fs.writeFile(
      path.join(dir, "devflow", "context", runId, "findings.md"),
      "# Findings\n\n### SEC-001 [P1] fixed - Unreviewed security fix\n",
      "utf8"
    );
    const blockerRes = await executeCompletionArchive(dir, { runId });
    assert.equal(blockerRes.ok, false);
    assert.equal(blockerRes.code, "finding_blocker");

    // 5. Stale/pending review blocks archive
    await fs.writeFile(
      path.join(dir, "devflow", "context", runId, "findings.md"),
      "# Findings\n\n_No active findings._\n",
      "utf8"
    );
    await fs.writeFile(
      path.join(dir, "devflow", "context", runId, "review.md"),
      passingReview.replace("**Status:** passed", "**Status:** pending"),
      "utf8"
    );
    const reviewBlockRes = await executeCompletionArchive(dir, { runId });
    assert.equal(reviewBlockRes.ok, false);
    assert.equal(reviewBlockRes.code, "review_blocked");

    // 6. Pure buildCompletionArchiveBuffer preserves exact bytes
    const built = buildCompletionArchiveBuffer({
      specBuffer: rawCrlfSpec,
      annotationLine: "<!-- devflow:completion {} -->",
      tryGuideSection: "1. Run `npm test`"
    });
    assert.equal(built.subarray(0, rawCrlfSpec.length).equals(rawCrlfSpec), true);
    assert.match(built.toString("utf8"), /## Try it now\n\n1\. Run `npm test`/);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test("CLI parseArgs and main route complete prepare and complete archive with options and JSON output", async () => {
  const prepOpts = parseArgs(["complete", "prepare", "042-sample-feature", "./my-repo", "--base-ref", "main", "--json"]);
  assert.equal(prepOpts.command, "complete");
  assert.equal(prepOpts.subcommandAction, "prepare");
  assert.equal(prepOpts.runId, "042-sample-feature");
  assert.equal(prepOpts.target, "./my-repo");
  assert.equal(prepOpts.baseRef, "main");
  assert.equal(prepOpts.json, true);

  const pathOnlyOpts = parseArgs(["complete", "prepare", "./my-repo", "--json"]);
  assert.equal(pathOnlyOpts.command, "complete");
  assert.equal(pathOnlyOpts.subcommandAction, "prepare");
  assert.equal(pathOnlyOpts.runId, undefined);
  assert.equal(pathOnlyOpts.target, "./my-repo");

  const archOpts = parseArgs([
    "complete", "archive", "--run-id", "042-sample", "--try-guide-file", "try.md", "--dry-run", "--allow-default-branch"
  ]);
  assert.equal(archOpts.command, "complete");
  assert.equal(archOpts.subcommandAction, "archive");
  assert.equal(archOpts.runId, "042-sample");
  assert.equal(archOpts.tryGuideFile, "try.md");
  assert.equal(archOpts.dryRun, true);
  assert.equal(archOpts.allowDefaultBranch, true);

  assert.throws(() => parseArgs(["complete", "bogus"]), /unknown complete action/i);

  const { dir, runId } = await initTempFeatureRepo();
  const origLog = console.log;
  const origError = console.error;
  const origExitCode = process.exitCode;
  const capture = async (args: string[]) => {
    const out: string[] = [];
    const err: string[] = [];
    process.exitCode = 0;
    console.log = (...items: unknown[]) => out.push(items.map(String).join(" "));
    console.error = (...items: unknown[]) => err.push(items.map(String).join(" "));
    try {
      await main(args);
      return {
        exitCode: process.exitCode ?? 0,
        stdout: out.join("\n"),
        stderr: err.join("\n")
      };
    } finally {
      console.log = origLog;
      console.error = origError;
      process.exitCode = origExitCode;
    }
  };

  try {
    const prepRes = await capture(["complete", "prepare", runId, dir, "--json"]);
    assert.equal(prepRes.exitCode, 0);
    const prepJson = JSON.parse(prepRes.stdout) as { ok: boolean; action: string; runId: string; annotation: { sourceTree: string } };
    assert.equal(prepJson.ok, true);
    assert.equal(prepJson.action, "prepare");
    assert.equal(prepJson.runId, runId);
    assert.match(prepJson.annotation.sourceTree, /^[0-9a-f]{40}$/);

    const dryArch = await capture(["complete", "archive", runId, dir, "--dry-run", "--json"]);
    assert.equal(dryArch.exitCode, 0);
    const dryJson = JSON.parse(dryArch.stdout) as { ok: boolean; written: boolean; dryRun: boolean };
    assert.equal(dryJson.ok, true);
    assert.equal(dryJson.written, false);
    assert.equal(dryJson.dryRun, true);

    const realArch = await capture(["complete", "archive", runId, dir, "--json"]);
    assert.equal(realArch.exitCode, 0);
    const realJson = JSON.parse(realArch.stdout) as { ok: boolean; written: boolean; destinationRelPath: string };
    assert.equal(realJson.ok, true);
    assert.equal(realJson.written, true);
    assert.equal(realJson.destinationRelPath, `devflow/history/features/${runId}.md`);

    // Second archive fails with exit code 1 (archive_exists)
    const dupArch = await capture(["complete", "archive", runId, dir, "--json"]);
    assert.equal(dupArch.exitCode, 1);
    const dupJson = JSON.parse(dupArch.stdout) as { ok: boolean; code: string };
    assert.equal(dupJson.ok, false);
    assert.equal(dupJson.code, "archive_exists");
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});
