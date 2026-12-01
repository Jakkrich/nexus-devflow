import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const runnerPath = path.resolve(__dirname, "../run-tsx-tests.mjs");

interface RunnerModule {
  resolveTestTargets(targets: readonly string[], cwd?: string): string[];
  buildTsxTestArgs(argv: readonly string[], cwd?: string): string[];
}

async function loadRunner(): Promise<RunnerModule> {
  return (await import(new URL("../run-tsx-tests.mjs", import.meta.url).href)) as RunnerModule;
}

test("buildTsxTestArgs expands directory targets deterministically without shell globs", async () => {
  const { buildTsxTestArgs } = await loadRunner();
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "devflow-tsx-runner-"));

  try {
    const testDir = path.join(tempDir, "test");
    fs.mkdirSync(path.join(testDir, "fixtures"), { recursive: true });
    fs.writeFileSync(path.join(testDir, "b.test.ts"), "", "utf8");
    fs.writeFileSync(path.join(testDir, "a.test.ts"), "", "utf8");
    fs.writeFileSync(path.join(testDir, "helper.ts"), "", "utf8");
    fs.writeFileSync(path.join(testDir, "fixtures", "nested.test.ts"), "", "utf8");

    const args = buildTsxTestArgs(
      ["--test-concurrency=1", "--test-name-pattern", "smoke", "test"],
      tempDir
    );

    assert.deepEqual(args, [
      "--test",
      "--test-concurrency=1",
      "--test-name-pattern",
      "smoke",
      path.join("test", "a.test.ts"),
      path.join("test", "b.test.ts")
    ]);
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

test("resolveTestTargets rejects missing targets and empty directories", async () => {
  const { resolveTestTargets } = await loadRunner();
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "devflow-tsx-empty-"));

  try {
    fs.mkdirSync(path.join(tempDir, "empty"));
    assert.throws(() => resolveTestTargets(["missing"], tempDir), /Test target not found/);
    assert.throws(() => resolveTestTargets(["empty"], tempDir), /No test files matching/);
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

test("run-tsx-tests.mjs executes a real .test.ts file inside a directory target", () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "devflow-tsx-exec-"));

  try {
    const testDir = path.join(tempDir, "suite");
    const markerPath = path.join(tempDir, "ran.txt");
    fs.mkdirSync(testDir, { recursive: true });
    fs.writeFileSync(
      path.join(testDir, "sample.test.ts"),
      `import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";

test("passes via directory expansion", () => {
  const ok: boolean = true;
  fs.writeFileSync(${JSON.stringify(markerPath)}, "executed", "utf8");
  assert.equal(ok, true);
});
`,
      "utf8"
    );

    const env = { ...process.env };
    delete env.NODE_TEST_CONTEXT;

    const result = spawnSync(
      process.execPath,
      [runnerPath, "--test-concurrency=1", "suite"],
      {
        cwd: tempDir,
        env,
        encoding: "utf8",
        stdio: ["ignore", "pipe", "pipe"]
      }
    );

    assert.equal(result.status, 0, result.stderr || result.stdout);
    assert.equal(fs.readFileSync(markerPath, "utf8"), "executed");
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});
