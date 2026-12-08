import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { promisify } from "node:util";
import {
  executeCompletionArchive,
  inspectSpecEol,
  prepareCompletionArchive
} from "../lib/completion-archive.js";

const exec = promisify(execFile);

async function git(dir: string, args: string[]): Promise<string> {
  const { stdout } = await exec("git", ["-C", dir, ...args], { encoding: "utf8" });
  return stdout;
}

async function initRepo(dir: string, autocrlf = false): Promise<void> {
  await git(dir, ["init", "-q"]);
  await git(dir, ["config", "user.email", "eol@example.com"]);
  await git(dir, ["config", "user.name", "Eol"]);
  if (autocrlf) {
    await git(dir, ["config", "core.autocrlf", "true"]);
  }
}

/** Writes bytes verbatim; the platform's newline translation must not interfere. */
async function writeRaw(filePath: string, bytes: Buffer): Promise<void> {
  await fs.writeFile(filePath, bytes);
}

const LF_SPEC = Buffer.from(
  "# Spec\n\n**Status:** verified\n\n## Implementation Checklist\n- [x] Task 1\n- [x] Task 2\n",
  "utf8"
);
const CRLF_SPEC = Buffer.from(LF_SPEC.toString("utf8").replace(/\n/g, "\r\n"), "utf8");
/** One CRLF among LF endings: what the fieldtest sample actually had (272B, 1 CRLF). */
const MIXED_SPEC = Buffer.from(
  "# Spec\r\n\n**Status:** verified\n\n## Implementation Checklist\n- [x] Task 1\n- [x] Task 2\n",
  "utf8"
);

test("inspectSpecEol classifies uniform LF, uniform CRLF, mixed, and no-newline files", () => {
  assert.equal(inspectSpecEol(LF_SPEC).mode, "lf");
  assert.equal(inspectSpecEol(CRLF_SPEC).mode, "crlf");
  assert.equal(inspectSpecEol(MIXED_SPEC).mode, "mixed");
  assert.equal(inspectSpecEol(Buffer.from("# Spec", "utf8")).mode, "none");

  const mixed = inspectSpecEol(MIXED_SPEC);
  assert.equal(mixed.crlf, 1, "one CRLF");
  assert.ok(mixed.bareLf > 0, "and the rest are bare LF");

  const crlf = inspectSpecEol(CRLF_SPEC);
  assert.equal(crlf.crlf, LF_SPEC.toString("utf8").split("\n").length - 1);
  assert.equal(crlf.bareLf, 0);
  assert.equal(crlf.bareCr, 0);
});

test("a spec with mixed line endings is refused instead of archived", async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "devflow-eol-mixed-"));
  try {
    await initRepo(dir);
    const runId = "001-mixed";
    const runDir = path.join(dir, "devflow", "context", runId);
    await fs.mkdir(runDir, { recursive: true });
    await writeRaw(path.join(runDir, "spec.md"), MIXED_SPEC);
    await git(dir, ["add", "-A"]);
    await git(dir, ["commit", "-q", "-m", "feat: mixed endings spec"]);

    const result = await prepareCompletionArchive(dir, { runId, allowDefaultBranch: true });
    assert.equal(result.ok, false);
    if (result.ok === false) {
      assert.equal(result.code, "mixed_line_endings");
      assert.match(result.message, /mixes line endings/);
      assert.match(result.message, /convert to LF|convert to CRLF/);
    }
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test("uniform LF, uniform CRLF, and a single-line spec with no newline all pass the EOL gate", async () => {
  for (const [label, bytes] of [
    ["lf", LF_SPEC],
    ["crlf", CRLF_SPEC],
    // No newline at all: nothing can be mixed, so it must not be blocked.
    ["none", Buffer.from("# Spec **Status:** verified", "utf8")]
  ] as const) {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), `devflow-eol-${label}-`));
    try {
      await initRepo(dir);
      const runId = `001-${label}`;
      const runDir = path.join(dir, "devflow", "context", runId);
      await fs.mkdir(runDir, { recursive: true });
      await writeRaw(path.join(runDir, "spec.md"), bytes);
      assert.equal(
        inspectSpecEol(bytes).mode,
        label === "none" ? "none" : label,
        `${label} fixture should classify as ${label}`
      );
      await git(dir, ["add", "-A"]);
      await git(dir, ["commit", "-q", "-m", `feat: ${label} spec`]);

      const result = await prepareCompletionArchive(dir, { runId, allowDefaultBranch: true });
      if (result.ok === false) {
        assert.notEqual(
          result.code,
          "mixed_line_endings",
          `${label} is not mixed and must not be refused as such: ${result.message}`
        );
      }
      assert.equal(result.ok, true, `${label} spec should prepare: ${JSON.stringify(result)}`);
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  }
});

/**
 * The archive path re-checks the spec because it can change after prepare.
 *
 * `executeCompletionArchive` calls prepare again first, so in practice the
 * prepare guard catches a mixed spec on a fresh archive call. This test pins the
 * behaviour a user sees from the archive side: it is refused, and no archive file
 * is left behind for a spec that could not be recovered after a clone.
 */
test("archive refuses a mixed-ending spec and writes no archive file", async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "devflow-eol-archive-"));
  try {
    await initRepo(dir);
    const runId = "001-archive-mixed";
    const runDir = path.join(dir, "devflow", "context", runId);
    await fs.mkdir(runDir, { recursive: true });
    await writeRaw(path.join(runDir, "spec.md"), MIXED_SPEC);
    await git(dir, ["add", "-A"]);
    await git(dir, ["commit", "-q", "-m", "feat: mixed endings spec"]);

    const result = await executeCompletionArchive(dir, { runId, allowDefaultBranch: true });
    assert.equal(result.ok, false, "archive must not accept a mixed-ending spec");
    assert.equal(result.code, "mixed_line_endings");
    assert.equal(result.written, false);

    const archiveExists = await fs
      .stat(path.join(dir, "devflow", "history", "features", `${runId}.md`))
      .then(() => true)
      .catch(() => false);
    assert.equal(archiveExists, false, "no archive file may be left behind");
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

/**
 * The recovery contract (`completion-recovery.md:10-17`) rebuilds the spec by
 * trying raw, uniform-LF and uniform-CRLF candidates against the recorded
 * `specBytes`/`specSha256`. This proves a uniformly-written spec still satisfies
 * it after a clone on a machine with `core.autocrlf=true`, which is the case the
 * new gate must NOT break.
 */
test("a uniformly LF spec stays recoverable after a clone with core.autocrlf=true", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "devflow-eol-recovery-"));
  try {
    const origin = path.join(root, "origin");
    await fs.mkdir(origin, { recursive: true });
    await initRepo(origin, true);

    const runId = "001-recover";
    const runDir = path.join(origin, "devflow", "context", runId);
    await fs.mkdir(runDir, { recursive: true });
    await writeRaw(path.join(runDir, "spec.md"), LF_SPEC);
    await git(origin, ["add", "-A"]);
    await git(origin, ["commit", "-q", "-m", "feat: lf spec"]);

    // The annotation pins bytes + digest over the raw spec as written.
    const originalSpec = await fs.readFile(path.join(runDir, "spec.md"));
    const specBytes = originalSpec.length;
    const specSha256 = (await import("node:crypto"))
      .createHash("sha256")
      .update(originalSpec)
      .digest("hex");

    const clone = path.join(root, "clone");
    // Pass autocrlf explicitly on the clone instead of relying on the machine's
    // global or system config. This test has to reproduce a Windows checkout, and
    // a CI runner (Linux) has no autocrlf set, so an implicit clone would check
    // out LF and the assertion below would fail for the wrong reason.
    await git(root, ["clone", "-q", "--no-local", "-c", "core.autocrlf=true", origin, clone]);

    // After the clone the working tree holds CRLF (autocrlf=true), exactly the
    // situation the fieldtest reported without a uniformly LF original.
    const clonedSpec = await fs.readFile(path.join(clone, "devflow", "context", runId, "spec.md"));
    const clonedText = clonedSpec.toString("latin1");
    assert.ok((clonedText.match(/\r\n/g) ?? []).length > 0, "the clone should have CRLF endings");

    const { createHash } = await import("node:crypto");
    const candidates = {
      raw: clonedSpec.subarray(0, specBytes),
      lf: Buffer.from(clonedText.replace(/\r\n/g, "\n"), "latin1").subarray(0, specBytes),
      crlf: Buffer.from(
        clonedText.replace(/\r\n/g, "\n").replace(/\n/g, "\r\n"),
        "latin1"
      ).subarray(0, specBytes)
    };

    const matches = Object.entries(candidates).filter(
      ([, buf]) => createHash("sha256").update(buf).digest("hex") === specSha256
    );
    assert.ok(
      matches.length >= 1,
      `no recovery candidate reproduced the recorded digest; tried ${Object.keys(candidates).join(", ")}`
    );
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});
