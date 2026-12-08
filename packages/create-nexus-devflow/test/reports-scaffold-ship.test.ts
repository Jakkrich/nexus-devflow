import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { promisify } from "node:util";

import {
  REPORTS_GITIGNORE_CONTENTS,
  ensureReportsIgnoreFiles,
  findIgnoredDeliverables
} from "../lib/commit-evidence.js";
import {
  buildTrackedIndex,
  shouldCopyTemplateEntry
} from "../scripts/prepare-template.js";

const exec = promisify(execFile);

async function git(dir: string, args: string[]): Promise<{ code: number; stdout: string }> {
  try {
    const result = await exec("git", ["-C", dir, ...args], { encoding: "utf8" });
    return { code: 0, stdout: result.stdout };
  } catch (error) {
    const err = error as { code?: number; stdout?: string };
    return { code: typeof err.code === "number" ? err.code : 1, stdout: String(err.stdout ?? "") };
  }
}

async function makeRepo(): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "devflow-reports-ship-"));
  await git(dir, ["init", "-q"]);
  await git(dir, ["config", "user.email", "reports@example.com"]);
  await git(dir, ["config", "user.name", "Reports"]);
  return dir;
}

const NOT_AN_ISSUE = { nameSet: new Set<string>() } as never;

test("the scaffold ships the reports ignore rules, and only those two files", () => {
  // `prepare-template` used to drop the whole `devflow/reports` prefix, so a
  // fresh project had no rule ignoring run noise at all.
  const inventory = NOT_AN_ISSUE;
  const tracked = buildTrackedIndex([
    "devflow/reports/.gitignore",
    "devflow/reports/.gitkeep",
    "devflow/reports/001-old/evidence.json"
  ]);

  assert.equal(
    shouldCopyTemplateEntry("devflow/reports/.gitignore", false, inventory, tracked),
    true,
    "the reports .gitignore must be copied into the scaffold"
  );
  assert.equal(
    shouldCopyTemplateEntry("devflow/reports/.gitkeep", false, inventory, tracked),
    true,
    "the reports .gitkeep must be copied so the folder survives a clone"
  );
  assert.equal(
    shouldCopyTemplateEntry("devflow/reports/001-old/evidence.json", false, inventory, tracked),
    false,
    "another project's reports must never be copied into the scaffold"
  );
  assert.equal(
    shouldCopyTemplateEntry("devflow/reports/001-old", true, inventory, tracked),
    false,
    "run report directories must never be copied into the scaffold"
  );
});

test("recording evidence creates the ignore files even without --artifact", async () => {
  const dir = await makeRepo();
  try {
    const created = await ensureReportsIgnoreFiles(dir);

    assert.deepEqual(created.sort(), ["devflow/reports/.gitignore", "devflow/reports/.gitkeep"]);
    assert.equal(
      await fs.readFile(path.join(dir, "devflow", "reports", ".gitignore"), "utf8"),
      REPORTS_GITIGNORE_CONTENTS
    );
    assert.equal(
      await fs.readFile(path.join(dir, "devflow", "reports", ".gitkeep"), "utf8"),
      ""
    );
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test("run noise stays ignored while the packet and copied artifacts get through", async () => {
  const dir = await makeRepo();
  try {
    await ensureReportsIgnoreFiles(dir);

    const runDir = path.join(dir, "devflow", "reports", "001-demo");
    const artifactsDir = path.join(runDir, "artifacts");
    await fs.mkdir(artifactsDir, { recursive: true });

    await fs.writeFile(path.join(runDir, "evidence.json"), '{"commit":"abc"}\n', "utf8");
    await fs.writeFile(path.join(runDir, "build.log"), "noise\n", "utf8");
    await fs.writeFile(path.join(artifactsDir, "proof.png"), "png\n", "utf8");

    // `check-ignore -q` exits 1 when the path is NOT ignored, 0 when ignored.
    const noise = await git(dir, ["check-ignore", "-q", "devflow/reports/001-demo/build.log"]);
    assert.equal(noise.code, 0, "build.log must stay ignored");

    const packet = await git(dir, ["check-ignore", "-q", "devflow/reports/001-demo/evidence.json"]);
    assert.equal(packet.code, 1, "evidence.json must travel");

    const artifact = await git(dir, [
      "check-ignore",
      "-q",
      "devflow/reports/001-demo/artifacts/proof.png"
    ]);
    assert.equal(artifact.code, 1, "copied proof files must travel");

    const gitignore = await git(dir, ["check-ignore", "-q", "devflow/reports/.gitignore"]);
    assert.equal(gitignore.code, 1, "the reports .gitignore must itself be committable");

    const keep = await git(dir, ["check-ignore", "-q", "devflow/reports/.gitkeep"]);
    assert.equal(keep.code, 1, "the reports .gitkeep must be committable");

    // The end-to-end proof: `git add -A` sweeps in the deliverables, not the noise.
    await git(dir, ["add", "-A"]);
    const staged = await git(dir, ["status", "--porcelain"]);
    assert.match(staged.stdout, /devflow\/reports\/001-demo\/evidence\.json/);
    assert.match(staged.stdout, /devflow\/reports\/001-demo\/artifacts\/proof\.png/);
    assert.doesNotMatch(staged.stdout, /build\.log/);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test("an existing reports gitignore is never overwritten", async () => {
  const dir = await makeRepo();
  try {
    const reportsDir = path.join(dir, "devflow", "reports");
    await fs.mkdir(reportsDir, { recursive: true });
    const custom = "# ours\n*.log\n";
    await fs.writeFile(path.join(reportsDir, ".gitignore"), custom, "utf8");

    const created = await ensureReportsIgnoreFiles(dir);

    assert.deepEqual(created, ["devflow/reports/.gitkeep"], "only the missing file is created");
    assert.equal(
      await fs.readFile(path.join(reportsDir, ".gitignore"), "utf8"),
      custom,
      "customised ignore rules must not be overwritten"
    );
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test("a project-authored blanket rule warns about the packet and the artifacts, not just the artifacts", async () => {
  const dir = await makeRepo();
  try {
    // A project that wrote its own rules with a blanket `*` hides the packet
    // too. Warning only about artifacts sent the reader to the wrong file.
    const reportsDir = path.join(dir, "devflow", "reports");
    await fs.mkdir(reportsDir, { recursive: true });
    await fs.writeFile(path.join(reportsDir, ".gitignore"), "# ours\n*\n", "utf8");

    const ignored = await findIgnoredDeliverables(dir, "001-demo");

    assert.equal(ignored.length, 2, `both deliverables must be reported, got: ${ignored.join(", ")}`);
    assert.match(ignored.join(" "), /001-demo\/evidence\.json/);
    assert.match(ignored.join(" "), /001-demo\/artifacts\//);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test("the shipped rules leave nothing ignored for a run", async () => {
  const dir = await makeRepo();
  try {
    await ensureReportsIgnoreFiles(dir);

    const ignored = await findIgnoredDeliverables(dir, "001-demo");

    assert.deepEqual(ignored, [], "the shipped rules must let both deliverables travel");
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});
