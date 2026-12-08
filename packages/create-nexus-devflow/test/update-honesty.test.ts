import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { promisify } from "node:util";

const exec = promisify(execFile);
const repoRoot = path.resolve(import.meta.dirname, "../../..");
const cliPath = path.join(repoRoot, "packages", "create-nexus-devflow", "dist", "bin", "create-nexus-devflow.js");
const binSource = path.join(repoRoot, "packages", "create-nexus-devflow", "bin", "create-nexus-devflow.ts");

test("`idea add` reaches its CLI handler instead of the AI-skill note", async () => {
  // Guard the source too: a future edit must not quietly drop `idea` from the
  // fall-through list, because the runtime test below would then be the only net.
  const source = await fs.readFile(binSource, "utf8");
  assert.match(
    source,
    /normalizedCmd === "idea"/,
    "the AI-skill intercept must let `idea` fall through to the real CLI command"
  );

  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "devflow-idea-honesty-"));
  try {
    await fs.mkdir(path.join(dir, "devflow"), { recursive: true });
    await fs.writeFile(path.join(dir, "devflow", "ideas.md"), "# Ideas\n", "utf8");

    const { stdout } = await exec(
      process.execPath,
      [cliPath, "idea", "add", "Add an offline export", "--target", dir],
      { encoding: "utf8" }
    );

    assert.doesNotMatch(
      stdout,
      /is an AI workflow skill, not a terminal CLI command/,
      "`idea add` must not be intercepted as an AI-only skill"
    );
    assert.match(stdout, /Idea added successfully/);

    const ideas = await fs.readFile(path.join(dir, "devflow", "ideas.md"), "utf8");
    assert.match(ideas, /Add an offline export/, "the idea must be written to devflow/ideas.md");
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test("the update spinner does not claim a network source it does not use", async () => {
  const source = await fs.readFile(binSource, "utf8");
  const updateLib = await fs.readFile(
    path.join(repoRoot, "packages", "create-nexus-devflow", "lib", "update.ts"),
    "utf8"
  );

  // update.ts works from the bundled template; it has no registry traffic.
  assert.doesNotMatch(updateLib, /\bfetch\(|https:\/\/registry\.npmjs\.org/);

  assert.doesNotMatch(
    source,
    /Checking for DevFlow updates\.\.\./,
    "the spinner must not promise a remote update check that never happens"
  );
  assert.match(
    source,
    /Comparing the local template with your project/,
    "the spinner should describe what update actually does"
  );
});
