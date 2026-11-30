import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import {
  calculateNextVersion,
  parseReleaseCliArgs,
  runReleasePreflight,
  tagRelease,
  type TagReleasePreflightOptions
} from "../tag-release.js";
import type { ReleaseReadinessReport } from "../check-release-readiness.js";

async function seedReleaseRepo(
  rootDir: string,
  options: {
    currentVersion?: string;
    changelog?: string;
    aiHandoff?: string | null;
  } = {}
): Promise<void> {
  const currentVersion = options.currentVersion ?? "3.0.1";

  await fs.mkdir(path.join(rootDir, ".nexus"), { recursive: true });
  await fs.mkdir(path.join(rootDir, "packages", "create-nexus-devflow"), { recursive: true });
  await fs.mkdir(path.join(rootDir, "packages", "nexus-devflow"), { recursive: true });
  await fs.mkdir(path.join(rootDir, "devflow", "context"), { recursive: true });

  await fs.writeFile(
    path.join(rootDir, "package.json"),
    JSON.stringify({ name: "nexus-devflow", version: currentVersion }, null, 2) + "\n",
    "utf8"
  );
  await fs.writeFile(
    path.join(rootDir, "packages", "create-nexus-devflow", "package.json"),
    JSON.stringify({ name: "@jakkrichm/create-nexus-devflow", version: currentVersion }, null, 2) + "\n",
    "utf8"
  );
  await fs.writeFile(
    path.join(rootDir, "packages", "nexus-devflow", "package.json"),
    JSON.stringify(
      {
        name: "nexus-devflow",
        version: currentVersion,
        dependencies: { "@jakkrichm/create-nexus-devflow": currentVersion }
      },
      null,
      2
    ) + "\n",
    "utf8"
  );
  await fs.writeFile(
    path.join(rootDir, ".nexus", "nexus-devflow.json"),
    JSON.stringify({ schemaVersion: 1, version: currentVersion }, null, 2) + "\n",
    "utf8"
  );
  await fs.writeFile(
    path.join(rootDir, "devflow", "context", "project-overview.md"),
    "# Project Overview\n",
    "utf8"
  );

  const defaultChangelog = [
    "# Changelog",
    "",
    "## [3.0.2] - 2026-11-30",
    "",
    "### Added",
    "- Added automated release pre-flight safety guards in `scripts/tag-release.ts`.",
    "",
    "### Migration & Upgrade",
    "- Run `npx nexus-devflow update` to refresh local workflow adapters.",
    "",
    "### Rollback Steps",
    "- Pin `npx @jakkrichm/create-nexus-devflow@3.0.1 update` or restore from `devflow/.state/backups/`.",
    "",
    `## [${currentVersion}] - 2026-11-27`,
    "",
    "### Added",
    "- Previous release."
  ].join("\n");

  await fs.writeFile(
    path.join(rootDir, "CHANGELOG.md"),
    options.changelog ?? defaultChangelog,
    "utf8"
  );

  if (options.aiHandoff !== null) {
    const defaultHandoff = [
      "# AI_HANDOFF",
      "",
      "## 2. Active Lock (lightweight conflict guard)",
      "",
      "| Provider / Agent | Branch / Worktree | Since | Task | Files touched |",
      "|---|---|---|---|---|",
      "| — | — | — | no active tasks | — |",
      "",
      "---"
    ].join("\n");

    await fs.writeFile(
      path.join(rootDir, "AI_HANDOFF.md"),
      options.aiHandoff ?? defaultHandoff,
      "utf8"
    );
  }
}

function cleanGitDeps(): Omit<TagReleasePreflightOptions, "targetVersion" | "typeOrVersion"> {
  return {
    gitStatus: () => "",
    activeBranch: () => "main",
    tagExists: () => false
  };
}

test("runReleasePreflight passes on clean repo, main branch, empty context, cleared lock, complete changelog, and unique tag", async () => {
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "tag-preflight-pass-"));
  try {
    await seedReleaseRepo(tempDir);
    await fs.mkdir(path.join(tempDir, "devflow", "context", ".cache"), { recursive: true });

    const result = await runReleasePreflight(tempDir, {
      targetVersion: "3.0.2",
      ...cleanGitDeps()
    });

    assert.equal(result.ok, true, `Expected pass, got failures: ${JSON.stringify(result.checks.filter((c) => !c.ok))}`);
    assert.equal(result.targetVersion, "3.0.2");
    assert.equal(result.checks.length, 6);
  } finally {
    await fs.rm(tempDir, { recursive: true, force: true });
  }
});

test("runReleasePreflight fails on dirty working tree", async () => {
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "tag-preflight-dirty-"));
  try {
    await seedReleaseRepo(tempDir);

    const result = await runReleasePreflight(tempDir, {
      targetVersion: "3.0.2",
      ...cleanGitDeps(),
      gitStatus: () => " M package.json\n"
    });

    assert.equal(result.ok, false);
    assert.equal(result.checks.find((c) => c.id === "clean_working_tree")?.ok, false);
  } finally {
    await fs.rm(tempDir, { recursive: true, force: true });
  }
});

test("runReleasePreflight fails on non-main branch and detached HEAD", async () => {
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "tag-preflight-branch-"));
  try {
    await seedReleaseRepo(tempDir);

    const featureResult = await runReleasePreflight(tempDir, {
      targetVersion: "3.0.2",
      ...cleanGitDeps(),
      activeBranch: () => "feature/133c-tag-release-preflight-guards"
    });
    assert.equal(featureResult.ok, false);
    assert.equal(featureResult.checks.find((c) => c.id === "main_branch")?.ok, false);

    const detachedResult = await runReleasePreflight(tempDir, {
      targetVersion: "3.0.2",
      ...cleanGitDeps(),
      activeBranch: () => {
        throw new Error("fatal: ref HEAD is not a symbolic ref");
      }
    });
    assert.equal(detachedResult.ok, false);
    assert.equal(detachedResult.checks.find((c) => c.id === "main_branch")?.ok, false);
  } finally {
    await fs.rm(tempDir, { recursive: true, force: true });
  }
});

test("runReleasePreflight fails when unarchived task directory exists under devflow/context/", async () => {
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "tag-preflight-context-"));
  try {
    await seedReleaseRepo(tempDir);
    await fs.mkdir(path.join(tempDir, "devflow", "context", "133c-tag-release-preflight-guards"), {
      recursive: true
    });
    await fs.writeFile(
      path.join(tempDir, "devflow", "context", "133c-tag-release-preflight-guards", "stage.md"),
      "# Stage\n",
      "utf8"
    );

    const result = await runReleasePreflight(tempDir, {
      targetVersion: "3.0.2",
      ...cleanGitDeps()
    });

    assert.equal(result.ok, false);
    const check = result.checks.find((c) => c.id === "zero_active_runs");
    assert.equal(check?.ok, false);
    assert.match(check?.message ?? "", /133c-tag-release-preflight-guards/);
  } finally {
    await fs.rm(tempDir, { recursive: true, force: true });
  }
});

test("runReleasePreflight checks AI_HANDOFF.md §2 Active Lock and passes when absent or cleared", async () => {
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "tag-preflight-lock-"));
  try {
    const lockedHandoff = [
      "# AI_HANDOFF",
      "",
      "## 2. Active Lock (lightweight conflict guard)",
      "",
      "| Provider / Agent | Branch / Worktree | Since | Task | Files touched |",
      "|---|---|---|---|---|",
      "| Codex | `feature/133c` | 2026-11-30 | Building guards | `scripts/tag-release.ts` |",
      "",
      "---"
    ].join("\n");

    await seedReleaseRepo(tempDir, { aiHandoff: lockedHandoff });
    const lockedResult = await runReleasePreflight(tempDir, {
      targetVersion: "3.0.2",
      ...cleanGitDeps()
    });
    assert.equal(lockedResult.ok, false);
    assert.equal(lockedResult.checks.find((c) => c.id === "ai_handoff_lock")?.ok, false);

    // Absent AI_HANDOFF.md should pass
    await fs.rm(path.join(tempDir, "AI_HANDOFF.md"));
    const absentResult = await runReleasePreflight(tempDir, {
      targetVersion: "3.0.2",
      ...cleanGitDeps()
    });
    assert.equal(absentResult.ok, true);
  } finally {
    await fs.rm(tempDir, { recursive: true, force: true });
  }
});

test("runReleasePreflight rejects missing, generic single-line, or incomplete CHANGELOG.md entries", async () => {
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "tag-preflight-changelog-"));
  try {
    // 1. Missing version section
    await seedReleaseRepo(tempDir, {
      changelog: "# Changelog\n\n## [3.0.1] - 2026-11-27\n- Old.\n"
    });
    const missingRes = await runReleasePreflight(tempDir, {
      targetVersion: "3.0.2",
      ...cleanGitDeps()
    });
    assert.equal(missingRes.ok, false);
    assert.equal(missingRes.checks.find((c) => c.id === "changelog_ready")?.ok, false);

    // 2. Generic single-line placeholder
    await fs.writeFile(
      path.join(tempDir, "CHANGELOG.md"),
      "# Changelog\n\n## [3.0.2] - 2026-11-30\n\n### Changed\n- Release v3.0.2\n",
      "utf8"
    );
    const genericRes = await runReleasePreflight(tempDir, {
      targetVersion: "3.0.2",
      ...cleanGitDeps()
    });
    assert.equal(genericRes.ok, false);
    assert.equal(genericRes.checks.find((c) => c.id === "changelog_ready")?.ok, false);

    // 3. Missing Rollback guidance
    await fs.writeFile(
      path.join(tempDir, "CHANGELOG.md"),
      [
        "# Changelog",
        "",
        "## [3.0.2] - 2026-11-30",
        "",
        "### Added",
        "- Real feature notes.",
        "",
        "### Migration",
        "- Run update."
      ].join("\n"),
      "utf8"
    );
    const incompleteRes = await runReleasePreflight(tempDir, {
      targetVersion: "3.0.2",
      ...cleanGitDeps()
    });
    assert.equal(incompleteRes.ok, false);
    assert.equal(incompleteRes.checks.find((c) => c.id === "changelog_ready")?.ok, false);
  } finally {
    await fs.rm(tempDir, { recursive: true, force: true });
  }
});

test("runReleasePreflight fails when git tag already exists", async () => {
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "tag-preflight-tag-"));
  try {
    await seedReleaseRepo(tempDir);

    const result = await runReleasePreflight(tempDir, {
      targetVersion: "3.0.2",
      ...cleanGitDeps(),
      tagExists: (tag) => tag === "v3.0.2"
    });

    assert.equal(result.ok, false);
    assert.equal(result.checks.find((c) => c.id === "unique_git_tag")?.ok, false);
  } finally {
    await fs.rm(tempDir, { recursive: true, force: true });
  }
});

test("tagRelease aborts before mutating any manifests or CHANGELOG.md when preflight fails (normal and dryRun)", async () => {
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "tag-release-preflight-fail-"));
  try {
    await seedReleaseRepo(tempDir);
    const initialRootPkg = await fs.readFile(path.join(tempDir, "package.json"), "utf8");
    const initialCreatePkg = await fs.readFile(
      path.join(tempDir, "packages", "create-nexus-devflow", "package.json"),
      "utf8"
    );
    const initialWrapperPkg = await fs.readFile(
      path.join(tempDir, "packages", "nexus-devflow", "package.json"),
      "utf8"
    );
    const initialManifest = await fs.readFile(path.join(tempDir, ".nexus", "nexus-devflow.json"), "utf8");
    const initialChangelog = await fs.readFile(path.join(tempDir, "CHANGELOG.md"), "utf8");

    const executed: string[] = [];
    for (const dryRun of [false, true]) {
      await assert.rejects(
        () =>
          tagRelease({
            projectRoot: tempDir,
            typeOrVersion: "patch",
            dryRun,
            push: false,
            preflightDeps: {
              ...cleanGitDeps(),
              activeBranch: () => "feature/not-main"
            },
            execCommand: (cmd) => {
              executed.push(cmd);
            }
          }),
        /pre-flight|main/i
      );
    }

    assert.deepEqual(executed, []);
    assert.equal(await fs.readFile(path.join(tempDir, "package.json"), "utf8"), initialRootPkg);
    assert.equal(
      await fs.readFile(path.join(tempDir, "packages", "create-nexus-devflow", "package.json"), "utf8"),
      initialCreatePkg
    );
    assert.equal(
      await fs.readFile(path.join(tempDir, "packages", "nexus-devflow", "package.json"), "utf8"),
      initialWrapperPkg
    );
    assert.equal(await fs.readFile(path.join(tempDir, ".nexus", "nexus-devflow.json"), "utf8"), initialManifest);
    assert.equal(await fs.readFile(path.join(tempDir, "CHANGELOG.md"), "utf8"), initialChangelog);
  } finally {
    await fs.rm(tempDir, { recursive: true, force: true });
  }
});

test("tagRelease dryRun does not mutate manifests or run commands when preflight passes", async () => {
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "tag-release-dryrun-"));
  try {
    await seedReleaseRepo(tempDir);
    const initialRootPkg = await fs.readFile(path.join(tempDir, "package.json"), "utf8");
    const executed: string[] = [];

    const result = await tagRelease({
      projectRoot: tempDir,
      typeOrVersion: "patch",
      dryRun: true,
      push: false,
      preflightDeps: cleanGitDeps(),
      execCommand: (cmd) => {
        executed.push(cmd);
      }
    });

    assert.deepEqual(result, { oldVersion: "3.0.1", newVersion: "3.0.2", tag: "v3.0.2" });
    assert.deepEqual(executed, []);
    assert.equal(await fs.readFile(path.join(tempDir, "package.json"), "utf8"), initialRootPkg);
  } finally {
    await fs.rm(tempDir, { recursive: true, force: true });
  }
});

test("tagRelease bumps 4 manifests, runs npm run check + npm test + evaluateReadiness BEFORE git commit/tag, and uses array git args", async () => {
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "tag-release-order-"));
  try {
    await seedReleaseRepo(tempDir);
    const events: string[] = [];

    const result = await tagRelease({
      projectRoot: tempDir,
      typeOrVersion: "patch",
      push: false,
      summary: "Preflight safety release",
      preflightDeps: cleanGitDeps(),
      execCommand: (cmd) => {
        events.push(`exec:${cmd}`);
      },
      evaluateReadiness: async (root): Promise<ReleaseReadinessReport> => {
        const rootPkg = JSON.parse(await fs.readFile(path.join(root, "package.json"), "utf8")) as {
          version: string;
        };
        assert.equal(rootPkg.version, "3.0.2", "Manifests must be bumped before evaluateReadiness runs");
        events.push("readiness");
        return { projectRoot: root, version: "3.0.2", ok: true, checks: [] };
      },
      runGitCommand: (args) => {
        events.push(`git:${args.join(" ")}`);
        return "";
      }
    });

    assert.deepEqual(result, { oldVersion: "3.0.1", newVersion: "3.0.2", tag: "v3.0.2" });

    const rootPkg = JSON.parse(await fs.readFile(path.join(tempDir, "package.json"), "utf8")) as { version: string };
    const createPkg = JSON.parse(
      await fs.readFile(path.join(tempDir, "packages", "create-nexus-devflow", "package.json"), "utf8")
    ) as { version: string };
    const wrapperPkg = JSON.parse(
      await fs.readFile(path.join(tempDir, "packages", "nexus-devflow", "package.json"), "utf8")
    ) as { version: string; dependencies: Record<string, string> };
    const manifest = JSON.parse(await fs.readFile(path.join(tempDir, ".nexus", "nexus-devflow.json"), "utf8")) as {
      version: string;
    };

    assert.equal(rootPkg.version, "3.0.2");
    assert.equal(createPkg.version, "3.0.2");
    assert.equal(wrapperPkg.version, "3.0.2");
    assert.equal(wrapperPkg.dependencies["@jakkrichm/create-nexus-devflow"], "3.0.2");
    assert.equal(manifest.version, "3.0.2");

    const checkIdx = events.indexOf("exec:npm run check");
    const testIdx = events.indexOf("exec:npm test");
    const readinessIdx = events.indexOf("readiness");
    const commitIdx = events.findIndex((e) => e.startsWith("git:commit "));
    const tagIdx = events.findIndex((e) => e.startsWith("git:tag "));

    assert.ok(checkIdx !== -1 && testIdx !== -1 && readinessIdx !== -1);
    assert.ok(commitIdx !== -1 && tagIdx !== -1);
    assert.ok(checkIdx < commitIdx && testIdx < commitIdx && readinessIdx < commitIdx);
    assert.ok(commitIdx < tagIdx);
    assert.equal(events.some((e) => e.startsWith("git:push ")), false);
  } finally {
    await fs.rm(tempDir, { recursive: true, force: true });
  }
});

test("tagRelease aborts before git commit/tag if evaluateReadiness fails", async () => {
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "tag-release-readiness-fail-"));
  try {
    await seedReleaseRepo(tempDir);
    const gitCalls: string[] = [];

    await assert.rejects(
      () =>
        tagRelease({
          projectRoot: tempDir,
          typeOrVersion: "patch",
          push: false,
          preflightDeps: cleanGitDeps(),
          execCommand: () => {},
          evaluateReadiness: async (root): Promise<ReleaseReadinessReport> => ({
            projectRoot: root,
            version: "3.0.2",
            ok: false,
            checks: [{ id: "tarball_hygiene", name: "Tarball", ok: false, message: "leaked file" }]
          }),
          runGitCommand: (args) => {
            gitCalls.push(args.join(" "));
            return "";
          }
        }),
      /readiness/i
    );

    assert.deepEqual(gitCalls, []);
  } finally {
    await fs.rm(tempDir, { recursive: true, force: true });
  }
});

test("runReleasePreflight supports runGitCommand DI and handles UTF-8 BOM in AI_HANDOFF.md", async () => {
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "tag-preflight-di-"));
  try {
    await seedReleaseRepo(tempDir, {
      aiHandoff:
        "\uFEFF# AI_HANDOFF\n\n## 2. Active Lock\n\n| Provider | Branch | Since | Task | Files |\n|---|---|---|---|---|\n| - |  | — | no active tasks | - |\n\n---\n"
    });

    const recordedCalls: string[][] = [];
    const passRes = await runReleasePreflight(tempDir, {
      targetVersion: "3.0.2",
      runGitCommand: (args) => {
        recordedCalls.push([...args]);
        if (args[0] === "status") return "";
        if (args[0] === "symbolic-ref") return "main\n";
        if (args[0] === "rev-parse") throw new Error("fatal: Needed a single revision");
        return "";
      }
    });

    assert.equal(passRes.ok, true);
    assert.deepEqual(recordedCalls, [
      ["status", "--porcelain"],
      ["symbolic-ref", "--short", "HEAD"],
      ["rev-parse", "--verify", "refs/tags/v3.0.2"]
    ]);

    const existingTagRes = await runReleasePreflight(tempDir, {
      targetVersion: "3.0.2",
      runGitCommand: (args) => {
        if (args[0] === "status") return "";
        if (args[0] === "symbolic-ref") return "main\n";
        if (args[0] === "rev-parse") return "deadbeef1234\n";
        return "";
      }
    });

    assert.equal(existingTagRes.ok, false);
    assert.equal(existingTagRes.checks.find((c) => c.id === "unique_git_tag")?.ok, false);
  } finally {
    await fs.rm(tempDir, { recursive: true, force: true });
  }
});

test("tagRelease pushes when push is enabled, aborts on npm run check failure, and never mutates CHANGELOG.md", async () => {
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "tag-release-push-"));
  try {
    await seedReleaseRepo(tempDir);
    const initialChangelog = await fs.readFile(path.join(tempDir, "CHANGELOG.md"), "utf8");
    const gitCalls: string[][] = [];

    await tagRelease({
      projectRoot: tempDir,
      typeOrVersion: "patch",
      push: true,
      summary: "Ship 3.0.2",
      preflightDeps: cleanGitDeps(),
      execCommand: () => {},
      evaluateReadiness: async (root): Promise<ReleaseReadinessReport> => ({
        projectRoot: root,
        version: "3.0.2",
        ok: true,
        checks: []
      }),
      runGitCommand: (args) => {
        gitCalls.push([...args]);
        return "";
      }
    });

    assert.equal(await fs.readFile(path.join(tempDir, "CHANGELOG.md"), "utf8"), initialChangelog);
    assert.deepEqual(gitCalls.at(-1), ["push", "origin", "main", "v3.0.2"]);

    // Verify failing npm run check blocks commit/tag
    await seedReleaseRepo(tempDir);
    const blockedGitCalls: string[][] = [];
    await assert.rejects(
      () =>
        tagRelease({
          projectRoot: tempDir,
          typeOrVersion: "patch",
          push: false,
          preflightDeps: cleanGitDeps(),
          execCommand: (cmd) => {
            if (cmd === "npm run check") {
              throw new Error("check failed");
            }
          },
          runGitCommand: (args) => {
            blockedGitCalls.push([...args]);
            return "";
          }
        }),
      /check failed/
    );
    assert.deepEqual(blockedGitCalls, []);
  } finally {
    await fs.rm(tempDir, { recursive: true, force: true });
  }
});

test("tagRelease verifyOnly delegates to evaluateReadiness without mutating manifests or running git", async () => {
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "tag-release-verify-only-"));
  try {
    await seedReleaseRepo(tempDir);
    const gitCalls: string[] = [];

    const passRes = await tagRelease({
      projectRoot: tempDir,
      verifyOnly: true,
      evaluateReadiness: async (root): Promise<ReleaseReadinessReport> => ({
        projectRoot: root,
        version: "3.0.1",
        ok: true,
        checks: [{ id: "semver_lockstep", name: "Lockstep", ok: true, message: "ok" }]
      }),
      runGitCommand: (args) => {
        gitCalls.push(args.join(" "));
        return "";
      }
    });

    assert.deepEqual(passRes, { oldVersion: "3.0.1", newVersion: "3.0.1", tag: "v3.0.1" });
    assert.deepEqual(gitCalls, []);

    await assert.rejects(
      () =>
        tagRelease({
          projectRoot: tempDir,
          verifyOnly: true,
          evaluateReadiness: async (root): Promise<ReleaseReadinessReport> => ({
            projectRoot: root,
            version: "3.0.1",
            ok: false,
            checks: [{ id: "semver_lockstep", name: "Lockstep", ok: false, message: "mismatch" }]
          })
        }),
      /readiness/i
    );
  } finally {
    await fs.rm(tempDir, { recursive: true, force: true });
  }
});

test("AC-1/AC-4: parseReleaseCliArgs handles flags before positional bump/version and calculateNextVersion validates semver strictly", () => {
  const dryMinor = parseReleaseCliArgs(["--dry-run", "minor"]);
  assert.equal(dryMinor.typeOrVersion, "minor");
  assert.equal(dryMinor.dryRun, true);
  assert.equal(dryMinor.push, true);

  const noPushExplicit = parseReleaseCliArgs(["--no-push", "v3.0.2", "--summary=Hotfix"]);
  assert.equal(noPushExplicit.typeOrVersion, "v3.0.2");
  assert.equal(noPushExplicit.push, false);
  assert.equal(noPushExplicit.summary, "Hotfix");

  assert.equal(calculateNextVersion("3.0.1", "v3.0.2"), "3.0.2");
  assert.equal(calculateNextVersion("3.0.1", "3.1.0-beta.1"), "3.1.0-beta.1");
  assert.throws(() => calculateNextVersion("3.0.1", "3.0.2invalid"), /invalid version/i);
});
