import { spawnSync } from "node:child_process";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const TEST_FILE_PATTERN = /\.test\.[cm]?[jt]s$/i;

const VALUE_FLAGS = new Set([
  "--test-concurrency",
  "--test-name-pattern",
  "--test-reporter",
  "--test-reporter-destination",
  "--test-shard",
  "--tsconfig"
]);

/**
 * Expands directory and file targets into an explicit sorted list of test file paths
 * so `tsx --test` works consistently across Windows cmd.exe and Node 20+.
 */
export function resolveTestTargets(targets, cwd = process.cwd()) {
  const files = [];

  for (const target of targets) {
    const resolvedTarget = path.resolve(cwd, target);
    let stat;
    try {
      stat = fs.statSync(resolvedTarget);
    } catch {
      throw new Error(`Test target not found: ${target}`);
    }

    if (stat.isDirectory()) {
      const entries = fs
        .readdirSync(resolvedTarget, { withFileTypes: true })
        .filter((entry) => entry.isFile() && TEST_FILE_PATTERN.test(entry.name))
        .map((entry) => path.join(target, entry.name))
        .sort((a, b) => a.localeCompare(b, "en"));

      if (entries.length === 0) {
        throw new Error(`No test files matching *.test.* found in directory: ${target}`);
      }
      files.push(...entries);
      continue;
    }

    if (stat.isFile()) {
      files.push(target);
      continue;
    }

    throw new Error(`Unsupported test target: ${target}`);
  }

  return files;
}

/**
 * Splits CLI args into `--test` flags and resolved test file paths.
 */
export function buildTsxTestArgs(argv, cwd = process.cwd()) {
  const flags = [];
  const targets = [];

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg.startsWith("-")) {
      flags.push(arg);
      if (VALUE_FLAGS.has(arg) && i + 1 < argv.length) {
        flags.push(argv[++i]);
      }
    } else {
      targets.push(arg);
    }
  }

  if (targets.length === 0) {
    throw new Error("Usage: node run-tsx-tests.mjs [tsx/node test flags...] <dir-or-file...>");
  }

  const resolvedFiles = resolveTestTargets(targets, cwd);
  return ["--test", ...flags, ...resolvedFiles];
}

function main() {
  const require = createRequire(import.meta.url);
  const tsxCliPath = require.resolve("tsx/cli");
  const args = buildTsxTestArgs(process.argv.slice(2), process.cwd());

  const result = spawnSync(process.execPath, [tsxCliPath, ...args], {
    stdio: "inherit",
    windowsHide: true
  });

  if (result.error) {
    throw result.error;
  }

  process.exit(result.status ?? 1);
}

const isDirectEntry =
  typeof process.argv[1] === "string" &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectEntry) {
  try {
    main();
  } catch (err) {
    console.error(err instanceof Error ? err.message : String(err));
    process.exit(1);
  }
}
