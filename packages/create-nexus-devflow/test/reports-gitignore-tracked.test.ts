import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { promisify } from "node:util";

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

const REPORTS_GITIGNORE = [
  "*",
  "!.gitignore",
  "!.gitkeep",
  "!*/",
  "!**/evidence.json",
  "!**/artifacts/",
  "!**/artifacts/**",
  ""
].join("\n");

const ROOT_GITIGNORE_REPORTS_BLOCK = [
  "devflow/reports/*",
  "!devflow/reports/.gitkeep",
  "!devflow/reports/.gitignore",
  "!devflow/reports/*/",
  "!devflow/reports/*/evidence.json",
  "!devflow/reports/*/*/evidence.json",
  "!devflow/reports/*/artifacts/",
  "!devflow/reports/*/artifacts/**"
].join("\n");

test("an Evidence Packet is trackable in a real repo while run noise stays ignored", async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "devflow-evidence-tracked-"));
  try {
    await git(dir, ["init", "-q"]);
    await git(dir, ["config", "user.email", "evidence@example.com"]);
    await git(dir, ["config", "user.name", "Evidence"]);

    await fs.mkdir(path.join(dir, "devflow", "reports", "001-demo", "verify-proof"), { recursive: true });

    // The two files DevFlow writes for a project: the repo root ignore list and
    // the per-run one. Both must let `evidence.json` through.
    await fs.writeFile(
      path.join(dir, ".gitignore"),
      `${ROOT_GITIGNORE_REPORTS_BLOCK}\n`,
      "utf8"
    );
    await fs.writeFile(path.join(dir, "devflow", "reports", ".gitignore"), REPORTS_GITIGNORE, "utf8");

    const packet = path.join(dir, "devflow", "reports", "001-demo", "evidence.json");
    const nestedPacket = path.join(dir, "devflow", "reports", "001-demo", "verify-proof", "evidence.json");
    const noise = path.join(dir, "devflow", "reports", "001-demo", "build.log");
    await fs.writeFile(packet, '{"commit":"abc"}\n', "utf8");
    await fs.writeFile(nestedPacket, '{"commit":"abc"}\n', "utf8");
    await fs.writeFile(noise, "noise\n", "utf8");

    // `check-ignore -q` exits 1 when the path is NOT ignored, 0 when it is.
    const packetIgnored = await git(dir, ["check-ignore", "-q", "devflow/reports/001-demo/evidence.json"]);
    assert.equal(packetIgnored.code, 1, "evidence.json must not be ignored");

    const nestedIgnored = await git(dir, [
      "check-ignore",
      "-q",
      "devflow/reports/001-demo/verify-proof/evidence.json"
    ]);
    assert.equal(nestedIgnored.code, 1, "nested evidence.json must not be ignored");

    const noiseIgnored = await git(dir, ["check-ignore", "-q", "devflow/reports/001-demo/build.log"]);
    assert.equal(noiseIgnored.code, 0, "run noise must stay ignored");

    const gitignoreIgnored = await git(dir, ["check-ignore", "-q", "devflow/reports/.gitignore"]);
    assert.equal(gitignoreIgnored.code, 1, "the reports .gitignore must be committable");

    const keepIgnored = await git(dir, ["check-ignore", "-q", "devflow/reports/.gitkeep"]);
    assert.equal(keepIgnored.code, 1, "the reports .gitkeep must be committable so the folder survives a clone");

    // The real proof: the packet shows up as an addition, the noise does not.
    await git(dir, ["add", "-A"]);
    const staged = await git(dir, ["status", "--porcelain"]);
    assert.match(staged.stdout, /devflow\/reports\/001-demo\/evidence\.json/);
    assert.match(staged.stdout, /devflow\/reports\/001-demo\/verify-proof\/evidence\.json/);
    assert.doesNotMatch(staged.stdout, /build\.log/);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test("a legacy blanket '*' reports gitignore is repaired in place by run-state, and a customised file is left alone", async () => {
  const repoRoot = path.resolve(import.meta.dirname, "../../..");
  const scriptPath = path.join(repoRoot, ".agents", "skills", "devflow-help", "scripts", "run-state.mjs");

  // Case 1: the legacy shape older DevFlow wrote (`*` alone) gets repaired.
  const legacyDir = await fs.mkdtemp(path.join(os.tmpdir(), "devflow-evidence-legacy-"));
  try {
    await fs.mkdir(path.join(legacyDir, "devflow", "reports"), { recursive: true });
    await fs.mkdir(path.join(legacyDir, "devflow", ".state"), { recursive: true });
    await fs.writeFile(path.join(legacyDir, "devflow", "reports", ".gitignore"), "*\n", "utf8");

    await exec(process.execPath, [
      scriptPath,
      "start",
      "--command", "devflow-mode",
      "--summary", "Legacy project run",
      "--boundary", "local-only",
      "--run-id", "001-demo",
      "--current", "0",
      "--total", "1",
      "--label", "features",
      "--target", legacyDir
    ]);

    const repaired = await fs.readFile(path.join(legacyDir, "devflow", "reports", ".gitignore"), "utf8");
    assert.match(repaired, /!\.gitignore/);
    assert.match(repaired, /!\*\*\/evidence\.json/);
  } finally {
    await fs.rm(legacyDir, { recursive: true, force: true });
  }

  // Case 2: a project with its own rules keeps them untouched.
  const customDir = await fs.mkdtemp(path.join(os.tmpdir(), "devflow-evidence-custom-"));
  try {
    await fs.mkdir(path.join(customDir, "devflow", "reports"), { recursive: true });
    await fs.mkdir(path.join(customDir, "devflow", ".state"), { recursive: true });
    const custom = "# ours\n*.log\n";
    await fs.writeFile(path.join(customDir, "devflow", "reports", ".gitignore"), custom, "utf8");

    await exec(process.execPath, [
      scriptPath,
      "start",
      "--command", "devflow-mode",
      "--summary", "Custom project run",
      "--boundary", "local-only",
      "--run-id", "001-demo",
      "--current", "0",
      "--total", "1",
      "--label", "features",
      "--target", customDir
    ]);

    const after = await fs.readFile(path.join(customDir, "devflow", "reports", ".gitignore"), "utf8");
    assert.equal(after, custom, "customised ignore rules must not be overwritten");
  } finally {
    await fs.rm(customDir, { recursive: true, force: true });
  }
});

