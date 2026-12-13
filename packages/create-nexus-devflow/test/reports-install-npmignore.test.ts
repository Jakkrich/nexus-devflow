import assert from "node:assert/strict";
import { execFile, execFileSync } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { promisify } from "node:util";
import { applyPreparedUpdate, prepareUpdate } from "../lib/update.js";

const exec = promisify(execFile);
const repoRoot = path.resolve(import.meta.dirname, "../../..");

async function git(dir: string, args: string[]): Promise<{ ok: boolean; stdout: string }> {
  try {
    const { stdout } = await exec("git", ["-C", dir, ...args], { encoding: "utf8" });
    return { ok: true, stdout };
  } catch (error) {
    const failure = error as { stdout?: string };
    return { ok: false, stdout: failure.stdout ?? "" };
  }
}

/**
 * Builds a minimal shipped template the way npm delivers it.
 *
 * npm renames a packaged `.gitignore` to `.npmignore` while installing, so the
 * template a published package contains has no `.gitignore` at all.
 */
async function copyTemplateAsNpmWouldInstall(target: string): Promise<void> {
  const reportsDir = path.join(target, "devflow", "reports");
  await fs.mkdir(reportsDir, { recursive: true });
  await fs.writeFile(path.join(target, "AGENTS.md"), "# AGENTS\n", "utf8");
  await fs.writeFile(path.join(reportsDir, ".gitkeep"), "", "utf8");
  const gitignoreBody = await fs.readFile(path.join(repoRoot, "devflow", "reports", ".gitignore"), "utf8");
  await fs.writeFile(path.join(reportsDir, ".npmignore"), gitignoreBody, "utf8");
}

test("installing from a package that lost .gitignore to npm still ignores run noise", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "devflow-npmignore-"));
  try {
    const template = path.join(root, "template");
    await copyTemplateAsNpmWouldInstall(template);

    // Precondition: npm really did take the ignore file away.
    const reportsDir = path.join(template, "devflow", "reports");
    await assert.rejects(
      () => fs.stat(path.join(reportsDir, ".gitignore")),
      "the fixture must start without .gitignore, the way an installed package does"
    );
    assert.equal(
      await fs
        .stat(path.join(reportsDir, ".npmignore"))
        .then(() => true)
        .catch(() => false),
      true,
      "the fixture must carry npm's renamed artefact"
    );

    const project = path.join(root, "project");
    await fs.mkdir(project, { recursive: true });
    execFileSync("git", ["init", "-q"], { cwd: project, stdio: "ignore" });

    const prepared = await prepareUpdate({
      targetDir: project,
      templateRoot: template,
      version: "3.2.3"
    });
    await applyPreparedUpdate(prepared, { replaceConflicts: true });

    const gitignore = await fs.readFile(path.join(project, "devflow", "reports", ".gitignore"), "utf8");
    assert.match(gitignore, /!\*\*\/evidence\.json/, "the packet must stay trackable");
    assert.match(gitignore, /!\*\*\/artifacts\/\*\*/, "copied proof must stay trackable");

    assert.equal(
      await fs
        .stat(path.join(project, "devflow", "reports", ".npmignore"))
        .then(() => true)
        .catch(() => false),
      false,
      "npm's rename artefact is removed once the real rules are written"
    );

    await fs.writeFile(path.join(project, "devflow", "reports", "build.log"), "noise\n", "utf8");
    const ignored = await git(project, ["check-ignore", "-q", "devflow/reports/build.log"]);
    assert.equal(ignored.ok, true, "run noise must still be ignored after install");

    const tracked = await git(project, ["check-ignore", "-q", "devflow/reports/001-demo/evidence.json"]);
    assert.equal(tracked.ok, false, "the evidence packet must not be ignored");
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test("a project that authored its own .npmignore keeps it", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "devflow-npmignore-own-"));
  try {
    const template = path.join(root, "template");
    await copyTemplateAsNpmWouldInstall(template);

    const project = path.join(root, "project");
    const reportsDir = path.join(project, "devflow", "reports");
    await fs.mkdir(reportsDir, { recursive: true });
    execFileSync("git", ["init", "-q"], { cwd: project, stdio: "ignore" });

    const ownNpmignore = "# ours\nnot-for-npm.txt\n";
    await fs.writeFile(path.join(reportsDir, ".npmignore"), ownNpmignore, "utf8");

    const prepared = await prepareUpdate({
      targetDir: project,
      templateRoot: template,
      version: "3.2.3"
    });
    await applyPreparedUpdate(prepared, { replaceConflicts: true });

    assert.equal(
      await fs.readFile(path.join(reportsDir, ".npmignore"), "utf8"),
      ownNpmignore,
      "a hand-authored .npmignore is not ours to delete"
    );
    assert.equal(
      await fs
        .stat(path.join(reportsDir, ".gitignore"))
        .then(() => true)
        .catch(() => false),
      true,
      "the ignore rules are still installed"
    );
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});
