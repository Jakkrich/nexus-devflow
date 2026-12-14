# Changelog

All notable changes to **Nexus-DevFlow** will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [3.2.4] - 2026-12-14

### Fixed
- **Restore `devflow/reports/.gitignore` when installed via npm**: npm renames a packaged `.gitignore` to `.npmignore` on install, so projects initialized or updated from the published package ended up with `devflow/reports/.npmignore` and no ignore rules for run logs. `applyPreparedUpdate` now skips copying `devflow/reports/.npmignore` as a managed template file (so a project-authored `.npmignore` is never overwritten or tracked in `.nexus/nexus-devflow.json`), materializes the real `devflow/reports/.gitignore` and `.gitkeep`, and removes npm's renamed `.npmignore` artefact only when it matches DevFlow's shipped rules.

### Tests
- Added `packages/create-nexus-devflow/test/reports-install-npmignore.test.ts` covering both npm-installed package layouts (`.gitignore` restored, artefact `.npmignore` removed, `build.log` ignored, `evidence.json` trackable) and preservation of a user-authored `devflow/reports/.npmignore`.

### Migration & Rollback
- **Migration**: Safe drop-in patch over `3.2.3`. Run `npx nexus-devflow update` (or `npx nexus-devflow update --dry-run` first) to ensure `devflow/reports/.gitignore` is restored in existing projects without overwriting custom `devflow/reports/.npmignore` files.
- **Rollback**: If reverting to `3.2.3`, run `npm install @jakkrichm/create-nexus-devflow@3.2.3` (or `git revert` the release commit) and verify `devflow/reports/.gitignore` remains intact.

## [3.2.3] - 2026-12-08

### Changed
- **One name for the project verification skill**: five shipped passages still said "verify driver skill" while the playbooks and the rest of the framework said "verify skill". All five now say `` `verify` skill ``, so the docs agree with each other and with the hygiene rule that already lists "driver skill" as a phrase not to ship.

### Migration & Upgrade
- Documentation and skill wording only; no behaviour changes and no config changes. Installing 3.2.3 over 3.2.2 is safe, and skipping it is also safe because the CLI is unchanged.
- Run `npx nexus-devflow update` if you want the corrected skill text in an existing project.

## [3.2.2] - 2026-12-08

### Fixed
- **`complete` finishes the job**: `complete prepare` no longer fails with "Could not locate local base branch ref" in a repository whose first branch is a feature branch; it falls back to the root commit and says so. `complete archive` now lists the ledger work that is still open (build-plan tick, HISTORY row, context cleanup) instead of silently leaving three manual steps behind, and never deletes the source context itself.
- **Evidence Packets travel with the repo, proof included**: `evidence record --artifact` used to store the recorder's absolute path, so `evidence reuse` rejected it on any other machine. Files outside the project are now copied into `devflow/reports/{run}/artifacts/` and stored relative. Packets written by older versions keep working without a hand edit.
- **A packet with no artifacts is no longer mislabelled**: it reports `no_artifacts_recorded` with a re-record hint instead of claiming to be a legacy report, and `evidence reuse` no longer describes a well-formed packet as legacy.
- **The CLI stops installing into a typo**: `npx nexus-devflow featre` used to create a 122-file project inside `./featre` and exit 0. Near-miss command names are now refused with `Did you mean "feature"?`, while an intentional directory such as `my-app` and `--target <dir>` keep working.
- **A missed line-ending mix is caught at archive time**: a `spec.md` that mixes CRLF with LF cannot be recovered after a clone on a machine with `core.autocrlf=true`, so `complete prepare` and `complete archive` now refuse it with `mixed_line_endings`. Uniform LF, uniform CRLF, and a file with no newline all still pass.
- **A fresh scaffold ships its reports ignore rules**: `devflow/reports/.gitignore` and `.gitkeep` are now created at install and repaired on every `evidence record`, so `git add -A` cannot sweep run noise into the first commit. A project that authored its own ignore file is warned about, never overwritten, and the warning names both the packet and the artifacts it hides.
- **Skill descriptions fit under the size cap again**: `complete` was at 386 of 400 characters, 14 short of the limit.

### Added
- **`npx nexus-devflow id allocate --slug <slug>`** reserves the next sequential running ID with a cross-worktree lock, runs the worktree guard, and creates the run workspace before releasing the lock.
- **`npx nexus-devflow id guard --run-id <id>`** reports whether this checkout may run that ID, naming the conflicting worktree path when another one already holds it.
- The `feature` and `implement` skills now call those commands instead of asking the agent to scan history, context folders, worktrees, and refs by hand, with the manual scan kept as a fallback when the CLI is unavailable.

### Tests
- A real `git clone --no-local` now has to reuse a recorded packet, and a CRLF checkout is asserted to be refused on the fingerprint rather than only described as such.
- Four command typos are pinned as refused, alongside `my-app` and `--target` as cases that must keep working.
- Packaging assertions moved to the package smoke test, where the template is known to be freshly built; the unit test previously read whatever `template/` happened to be on disk, which could fail on a stale copy and pass once the pack cycle rewrote it.

### Migration & Upgrade
- No breaking changes to existing `.agents/skills/`, `.claude/skills/`, or `devflow/` project layouts.
- Run `npx nexus-devflow update --dry-run` followed by `npx nexus-devflow update` to refresh framework files. Existing projects gain the reports ignore rules on their next `evidence record`, or from the updated scaffold.
- If a run's `spec.md` mixes line endings, resave it with a single ending before running `/complete`; the command now refuses it with an explanation rather than writing an archive that a clone could not recover.

## [3.2.1] - 2026-12-08

### Fixed
- **Evidence Packets survive a clone**: `devflow/reports/.gitignore` was a bare `*`, so the packet the delivery gate requires was ignored and never reached a fresh clone. The generated ignore file now keeps `evidence.json` while every other report artifact stays out.
- **Quality gate no longer calls a dirty tree clean**: `check-gate` now reads the working tree and reports uncommitted files instead of printing "Workspace is clean with 0 blockers" while edits were pending. The gate also reads Git fresh rather than from the 2 second status cache.
- **`complete archive` respects the checklist**: a living spec with open `- [ ]` steps is refused with `incomplete_checklist`, matching what the gate already blocked. Nested checklists whose children are all ticked now count as done.
- **`idea add` is a real command again**: it was swallowed as an AI-skill name and exited with a note, so the CLI could never create an idea.
- **`update` no longer claims to check for updates**: the spinner said "Checking for DevFlow updates..." although the command only compares the local template with the project on disk.
- **Config docs match the validator**: `execution.tier` no longer advertises `manual`, and `delivery.gate` documents all four accepted values. A JSON Schema for `devflow/config.json` is now published at `schemas/config.schema.json`, so the documented `$schema` URL resolves.

### Tests
- Restored 12 tests in `status.test.ts` that never ran: `parseArgs(["idea", "add", ...])` called `process.exit(0)` and killed the file after three tests.
- Schema/docs parity now checks every enum in the published schema against the union type that governs it, with guards for an unmapped or removed enum.

### Migration & Upgrade
- No breaking changes to existing `.agents/skills/`, `.claude/skills/`, or `devflow/` project layouts.
- Run `npx nexus-devflow update --dry-run` followed by `npx nexus-devflow update` to refresh framework files.

### Rollback Steps
- Restore previous framework files from `devflow/.state/backups/` or pin `3.2.0` (`npx @jakkrichm/create-nexus-devflow@3.2.0`).

## [3.2.0] - 2026-12-01

### Added
- **First-Class Grok Build (`grok`) Adapter & `cursor` Alias**: Added centralized adapter registry in `packages/create-nexus-devflow/lib/adapters.ts` (`VALID_ADAPTERS`, `ADAPTER_ALIASES`, `ADAPTER_CLI_CHOICES`, `ADAPTER_SKILLS_PATHS`, `MANAGED_ADAPTER_ROOTS`, `normalizeLogicalAdapter`, `resolveAdapterList`) supporting `grok` (with `cursor` normalized as an alias for `grok` over `.agents/skills/` and `AGENTS.md`), CLI flags `--grok`, `--cursor`, `--adapter grok`, `--adapter cursor`, and `AGENT_ADAPTERS.grok` in `scripts/e2e/harness.ts`.
- **Windows Node 20 Test & Template Helpers**: Added explicit test directory expansion in `scripts/run-tsx-tests.mjs` and explicit normalized relative-path copying (`copyFilteredTree`) in `packages/create-nexus-devflow/scripts/prepare-template.ts` for Windows Node 20 compatibility.

### Changed
- **Unified Adapter Consumers & Documentation**: Wired `update.ts`, `project-metadata.ts`, `review.ts`, `doctor.ts`, `bin/create-nexus-devflow.ts`, and `scripts/scaffold-sandbox.ts` to the single `adapters.ts` registry; expanded unit tests (`adapters.test.ts`, `update.test.ts`, `project-metadata.test.ts`, `review.test.ts`, `scaffold-sandbox.test.ts`, `e2e-harness.test.ts`) and updated `AGENTS.md`, `devflow/workflow.md`, skill references, READMEs, and web docs (`docs/`).

### Migration & Upgrade
- No breaking changes to existing `.agents/skills/`, `.claude/skills/`, or `devflow/` project layouts.
- Run `npx nexus-devflow update --dry-run` followed by `npx nexus-devflow update` to refresh managed skill references while preserving `AI_HANDOFF.md`, `devflow/config.json`, plans, and history; projects targeting Cursor/Grok Build can install or update directly with `--grok` or `--cursor`.

### Rollback Steps
- Restore previous framework files from `devflow/.state/backups/` or pin `3.1.1` (`npx @jakkrichm/create-nexus-devflow@3.1.1 update`) if needed.

## [3.1.1] - 2026-11-30

### Added
- **Ultra-Clean Purge & Web Docs Completeness Automation**: Added `validateUltraCleanPurge` in `scripts/validate-framework.ts`, seeded-mismatch unit tests in `scripts/test/ultra-clean-purge.test.ts` and `scripts/test/docs-completeness.test.ts`, and automated web docs coverage checks in `scripts/check-docs-completeness.ts` (`npm run check:docs` wired into `npm run validate:docs`).
- **Web Docs QoL, Getting Started & `AI_HANDOFF.md` Guide**: Added offline `file://` search (`docs/js/search-index.js`), keyboard search navigation, code-block copy buttons, sidebar quick filter, heading `#` anchors, reading progress bar, back-to-top button, post-install workspace folder tree (`getting-started` and `file-reference`), and a dedicated `AI_HANDOFF.md` (§0–§6 + Update/Uninstall Immunity) section.

### Changed
- **Minimal Opt-in Extensions Surface**: Simplified bundled opt-in extras in `extras/skills/` and interactive Setup/Update Checkbox to `browseros-neo` only (`lib/skill-registry-engine.ts`, `lib/skill-manager.ts`, `bin/create-nexus-devflow.ts`, `lib/doctor.ts`, `lib/update.ts`).
- **Updated Docs & Playwright Verification**: Removed the standalone app-scaffolding prerequisite from Getting Started (`docs/index.html`, `scripts/data/start-pages.ts`) so onboarding begins directly with `npx nexus-devflow`, regenerated 42 docs pages (`npm run build:docs`), and updated `e2e/docs-site.spec.ts` + `scripts/verify-update-resilience.ts`.

### Removed
- Purged Visual Companions (`archify`, `diagram-design` across `.agents/skills/`, `.claude/skills/`, and `evals/routing/`), 7 retired bundled extras (`ci`, `convert-any-to-md`, `release`, `rollback`, `setup-tests`, `vendor`, `verify-harness`), `devflow/.vendor/` + `.gitignore` vendor entry, retired `docs/commands/*` pages, and third-party Git repository installer/immunity machinery (`DefaultGitRepositoryAdapter`, `SkillRepositoryAdapter`, `KNOWN_SKILL_ALIASES`, `DEVFLOW_PROTECTED_SKILLS`, `thirdPartySkills`, `customVendorSkills`, `skill update/restore`, `--name`, `--all`).

### Migration & Upgrade
- Run `npx nexus-devflow update --dry-run` followed by `npx nexus-devflow update` to sync the cleaned Core Skills while keeping existing plans, `AI_HANDOFF.md`, `devflow/config.json`, and any already-installed local workspace files intact.
- If upgrading interactively and using BrowserOS neo MCP, keep `browseros-neo` selected at Step `[3/3]` (or install anytime via `npx nexus-devflow skill add browseros-neo`). Third-party skills must now be maintained directly as local skills rather than via `skill add <git-url>` or `skill update`.

### Rollback Steps
- Restore overwritten workflow files from backups under `devflow/.state/backups/` or pin `3.1.0` (`npx @jakkrichm/create-nexus-devflow@3.1.0 update`) if any retired bundled extras (`setup-tests`, `ci`, `release`, `rollback`, `vendor`, `convert-any-to-md`, `verify-harness`) or `skill update` Git installer flows are still required.

## [3.1.0] - 2026-11-30

### Added
- **Deterministic Overview Stamping & Verification CLI (`133a`)**: Added `stampOverviewContent`, `runOverviewStamp`, and `runOverviewCheck` in `packages/create-nexus-devflow/lib/overview-integrity.ts` and exposed `npx nexus-devflow overview stamp [--dry-run] [--json]` and `overview check [--json]` so user projects compute checkbox-normalized `devflow:source-hash` (`project-overview.md`), enforce the `< 20,000`-byte ceiling, and reject placeholders or symlinks deterministically instead of relying on LLM calculations.
- **Deterministic Completion Archive CLI (`133b`)**: Added `packages/create-nexus-devflow/lib/completion-archive.ts` (`prepareCompletionArchive`, `buildCompletionArchiveBuffer`, `executeCompletionArchive`) and exposed `npx nexus-devflow complete prepare` and `complete archive` (`--dry-run`, `--json`, `--base-ref`, `--try-guide-file`, `--allow-default-branch`) to replace inline `node -e` scripts with cross-platform temporary-index `sourceTree` capture, `lstat` `absentOptional` proof, raw `specBytes`/`specSha256` verification, findings/review gating, and exclusive (`wx`) archive creation.
- **Maintainer Release Pre-flight Safety Guards (`133c`)**: Added 6-gate `runReleasePreflight` (`clean_working_tree`, `main_branch`, `zero_active_runs`, `ai_handoff_lock`, `changelog_ready`, `unique_git_tag`), flag-order-agnostic `parseReleaseCliArgs`, strict semver validation (`calculateNextVersion`), and pre-commit/tag full verification (`npm run check`, `npm test`, `evaluateReleaseReadiness`) in `scripts/tag-release.ts`.

### Changed
- **Skill Alignment (`overview`, `complete`, `publish-devflow`)**: Updated `.agents/skills/{overview,complete,publish-devflow}/` (synced to `.claude/skills/`) to invoke the deterministic CLI helpers and removed the generic single-line `CHANGELOG.md` auto-insert fallback from `scripts/tag-release.ts`.
- **Shared Changelog Parser & BOM Hygiene**: Shared `extractChangelogVersionSection` from `scripts/check-release-readiness.ts` with UTF-8 BOM stripping across release readiness checks.

### Migration & Upgrade
- No breaking changes to existing `3.0.1` workspace layouts, `devflow/config.json`, or living spec formats.
- Run `npx nexus-devflow update --dry-run` followed by `npx nexus-devflow update` to sync the updated `overview` and `complete` skill instructions while preserving your `AI_HANDOFF.md`, plans, and `devflow/config.json`.

### Rollback Steps
- Restore overwritten workflow skill files from timestamped backups under `devflow/.state/backups/` or pin the previous release via `npx @jakkrichm/create-nexus-devflow@3.0.1 update`.

## [3.0.1] - 2026-11-27

### Added
- **Cross-Provider `AI_HANDOFF.md` Hub**: Shipped sanitized starter [`devflow/reference/ai-handoff-template.md`](./devflow/reference/ai-handoff-template.md) packaged as `AI_HANDOFF.md`, integrated §0–§2 and §6 session bootstrap into `AGENTS.md` / `CLAUDE.md`, wired `/onboard` (including brownfield & local-only Git tracking), `/implement` (§2 Active Lock claiming), `/complete` (lock clear, §1 update, §6 recent handoffs prepend), and `/devflow-help` / `doctor` (`ai_handoff_hub` check).
- **Non-Destructive Handoff Preservation & Template Hygiene**: Protected user-authored `AI_HANDOFF.md` files via `USER_PRESERVED_SEED_FILES` in `lib/update.ts`, `uninstall.ts`, `doctor.ts --fix`, `prepare-template.ts`, `smoke-package.ts`, and `check-release-readiness.ts` so installer updates or uninstalls never delete or overwrite existing team handoffs, verified by live CLI `/onboard` -> `/implement` -> `/complete` E2E checks (`13/13`).

### Fixed
- **Standalone v3 Engine & QA Round 1–3 Hardening (`8d20a47`, `1b33289`)**: Removed external starter-kit and `execution.engine` coupling, stabilized Multi-Run `runId`/`activeRuns` status resolution, enforced `when-sensitive` and `malformed` spec completion gating, excluded transient `.state`/`reports` artifacts from `review.ts` staleness checks, stripped UTF-8 BOM across parsers, added JS `node --check` fallback, and aligned `run-state.mjs` progress label inheritance.

### Migration & Upgrade
- Version `3.0.0` was superseded by `3.0.1` to avoid npm version collision with an earlier `@jakkrichm/create-nexus-devflow@3.0.0` artifact while synchronizing both `@jakkrichm/create-nexus-devflow` and `nexus-devflow` at `3.0.1`.
- Run `npx nexus-devflow update --dry-run` followed by `npx nexus-devflow update` (cleanly seeds `AI_HANDOFF.md` when absent and preserves existing `AI_HANDOFF.md`, plans, and `devflow/config.json`).

### Rollback Steps
- Restore overwritten workflow files from timestamped backups under `devflow/.state/backups/` or pin the previous v2 release via `npx @jakkrichm/create-nexus-devflow@2.21.0 update`.

## [3.0.0] - 2026-11-26

### Added
- **DevFlow v3 Lead-Coordinator & Playbooks (`131a`, `131b`)**: Introduced `execution` policy (`tier`, `autoApproveSpec`, `autoCommitFeatureBranch`), `delivery.gate: "option-a-evidence-packet"`, `/devflow-mode` + 5 core `playbooks/` (`feature`, `bug-fix`, `refactor`, `discovery`, `autonomous-queue`), `check-playbooks.mjs`, and unified `/devflow-help` (Interactive Guide, Status & Doctor).
- **Evidence-First Verification & Multi-IDE Matrix (`131c`, `131d`)**: Added `lib/evidence-packet.ts`, `/onboard` project-local `/verify` driver bootstrap, Prove-by-Run `unverified` findings gate, `opencode` support in `scripts/e2e/harness.ts` (5 adapters × 3 roles installer matrix), and bilingual Thai/English routing evals (`129/129`).
- **Planning & Overview Integrity Gate (`119`)**: Added `lib/overview-integrity.ts`, `devflow:source-hash` stamping + placeholder/20KB hard-stop in `scripts/overview.ts`, sanitized starter planning templates in `prepare-template.ts`, and `overview_integrity` check in `doctor.ts`.
- **Production Release Readiness Gate (`125`)**: Added `scripts/check-release-readiness.ts` (`npm run check:release`) and upgraded `scan-doc-contract.ts` to catch retired command references outside migration/alias notes.

### Fixed
- Fixed single-adapter Core Skill classification and `doctor.ts` third-party sync accuracy when `agent-bundle.manifest.json` is absent in user workspaces (`lib/skill-registry-engine.ts`, `lib/doctor.ts`).

### Breaking Changes & Migration Guide (v2 → v3)
- Replaced `/autopilot` and `/continuous` with `/devflow-mode` (`--all` / `--max <N>`).
- Consolidated `/devflow`, `/devflow-status`, and `/devflow-doctor` into `/devflow-help`.
- Removed deprecated Web Dashboard / Studio UI (`128`); use `npx nexus-devflow status` or `npx nexus-devflow mcp`.
- **How to Migrate**: Run `npx nexus-devflow update --dry-run` followed by `npx nexus-devflow update` to prune retired skill folders and install `/devflow-mode` + `/devflow-help` while preserving user-owned plans and `devflow/config.json`.

### Rollback Steps
- If an existing workspace must revert to v2 after upgrading, restore overwritten files from the timestamped installer backup under `devflow/.state/backups/` or pin the previous release via `npx @jakkrichm/create-nexus-devflow@2.21.0 update`.

## [2.21.0] - 2026-11-26

### Added
- **Deterministic 3-Layer Verification Gate (`verify-layers` / `check-pipeline.ts`)**:
  - Added `packages/create-nexus-devflow/lib/check-pipeline.ts`, tooling command `verify-layers` (`packages/create-nexus-devflow/lib/tooling/commands/verify-layers.ts`), and CLI subcommand `create-nexus-devflow verify-layers` (`--dry-run`, `--json`) to detect changed-file languages and run fail-fast checks across Layer 1 (per-language lint/typecheck), Layer 2 (test suites), and Layer 3 (TLA+/Lean formal verification when guarded paths change).
  - Enforced explicit `requiredLib` and `installHint` metadata per language (`typescript`, `javascript`, `python`, `php`, `rust`, `go`, `tla`, `lean`), including Composer/`vendor/bin` detection for PHP (`php -l`, PHPStan/Larastan, Pint, PHPCS, Pest, PHPUnit), stopping immediately with exit code `1` on missing libraries or command failures.
  - Integrated `verify-layers --json` as Step 1.5 hard gate in `.agents/skills/check/reference/verify.md` (and synced `.claude/skills/check/reference/verify.md`), plus unit and real-workspace tests in `packages/create-nexus-devflow/test/check-pipeline.test.ts`.
- **DevFlow Repository Formal Spec & Template Exclusion (`formal/` + `run-isolation-formal`)**:
  - Added `formal/RunStateAllocation.tla`, `formal/RunStateAllocation.cfg`, `formal/check-run-isolation.ts` (exhaustive BFS state-space model checker with `--prove-detection` and `branch-context.ts` parity probes), `formal/check-layers.json`, and repo-local `.agents/skills/run-isolation-formal/SKILL.md` (synced to `.claude/skills/run-isolation-formal/`).
  - Updated `prepare-template.ts` and `prepare-template.test.ts` to strictly exclude `formal/`, `devflow/check-layers.json`, and local formal verification skills from published user `template/` packages.
- **Multi-Adapter E2E Harness & `/implement -> /check` Scenario (`scripts/e2e/`)**:
  - Refactored `scripts/e2e/harness.ts` around an `AGENT_ADAPTERS` registry supporting `claude`, `codex`, `antigravity` (`agy`), and `copilot`, added `--agent` / `--model` flags to `scripts/e2e/run.ts`, isolated `codex` (`--ignore-user-config` + stdin prompt) and `claude` (`--strict-mcp-config`), and fixed Windows `.cmd` shim quoting in `resolveSpawnSpec()`.
  - Added minimal runnable scenario `scripts/e2e/scenarios/implement-check.ts` and unit tests in `scripts/test/e2e-harness.test.ts`.

## [2.20.6] - 2026-11-19

### Added
- **Multi-Chat Safe Isolation, Worktree Guard & Aggregated Status (Feature 130)**:
  - Isolated per-run activity state in `devflow/.state/runs/{run-id}.json` (`run-state.mjs` `--run-id`, `--branch`, `--worktree`, `--handoff-*` flags; `readAllRunStates()` in `run-state.ts`) while preserving legacy `run.json` fallback compatibility.
  - Added `listGitWorktrees()`, `listGitLocalBranches()`, `resolveGitCommonDir()` in `git-status.ts`, and `evaluateWorktreeGuard()` + `reserveNextRunningId()` (`wx` atomic lockfiles under `<gitCommonDir>/devflow-id-reservations/`) in `branch-context.ts` to prevent concurrent checkout/branch collisions and duplicate Running IDs across linked worktrees.
  - Extended `ActiveContextEngine`, `listWorktreeRunContexts()`, and `ProjectStatusEngine` (`status` / `formatHuman()`) to aggregate active runs and `stage.md` handoff summaries read-only across all linked worktrees.
  - Added formal concurrency verification script `scripts/verify-concurrent-run-isolation.ts` (`npm run verify:concurrent-isolation`, 29 checks) and repo-local `concurrent-run-isolation-proof` skill.
- **Verification Harness & Update Resilience Skills**: Added opt-in `extras/skills/verify-harness/` skill for project verification harnesses (registered in `KNOWN_SKILL_ALIASES`), repo-local `/verify` CLI E2E skill, and `scripts/verify-update-resilience.ts` (`npm run verify:update-resilience`) + `/update-resilience-proof` skill.

### Changed
- **Onboarding Docs & Grouped CLI Help**: Aligned `README.md`, `README.th.md`, `packages/create-nexus-devflow/README.md`, `devflow/workflow.md`, and `docs/workflow-surface-map/index.html` with actual CLI commands (`update --dry-run`), Node `>=18.17`, and task-isolated `{xxx-slug}/spec.md` paths; grouped `create-nexus-devflow --help` output into core vs advanced commands.
- **Repo-Local Maintainer Boundary**: Moved maintainer-only `publish-devflow` from `extras/skills/` to repo-local `.agents/skills/` and `.claude/skills/` so it is excluded from published npm packages.

## [2.20.5] - 2026-11-18

### Added
- **Completion Gate Checker (`verify-completion-gate`)**: Added `scripts/verify-completion-gate.ts` and `npm run verify:completion-gate`, plus the project skill in `.agents/skills/verify-completion-gate/` and `.claude/skills/verify-completion-gate/`. The check calls `classifyWorkEvidence`, `selectCompletion`, and `isReviewBlocked` across 622080 finite cases. A run is `ready` to archive only when the checklist, blocking findings, Git, the review gate health uses, and a real passed-check signal are clear. Exit 0 means only the recorded findings `stage-mention` and `workflow-gate` still reproduce. Those two are known gaps, not a fix in this release.

### Changed
- **Run Activity Wording**: Renamed leftover "dashboard" labels for `devflow/.state/run.json` to run activity and run state in `devflow/workflow.md`, the `devflow`, `complete`, and `audit` skills, the doctor reset prompt, `run-state.mjs` messages, and `run-state.ts` warnings. `dashboard`, `ui`, and `studio` stay removed. The current surface is `nexus-devflow status` or `nexus-devflow mcp`. The doctor prompt is now `Reset the malformed run state now?`.

## [2.20.4] - 2026-11-18

### Removed
- **Legacy `.mjs` Scripts & Broken Test Runners (Fix 129)**: Removed 21 obsolete script files in `scripts/` superseded by TypeScript tooling (`validate-framework.mjs`, `validate-all.mjs`, `analyze-token-usage.mjs`, `analyze-token-usage.d.ts`, `analyze-token-usage.d.mts`, `check-skill-budgets.d.ts`, `standardize-command-invocations.mjs`, and 14 broken `scripts/test-*.mjs` files) along with 9 stale script keys in `package.json` (`render:html:test`, `report:html:test`, `artifact-language:test`, `validate:manual-review:test`, `validate:stage-content:test`, `validate:run-status:test`, `validate:checklists:test`, `validate:skills:test`, `validate:verify-impact:test`), while preserving active `scripts/lib/render-html/` and TypeScript test suites (`scripts/test/*.test.ts`).
- **Obsolete Blueprint Dashboard Mockup**: Removed `devflow/reference/mockup.html` leftover from Feature 128 so `prepare-template.ts` no longer bundles the retired dashboard mockup into published `template/` packages.

### Fixed
- **CLI Entrypoint Cleanup (`analyze-token-usage.ts`)**: Removed the stale `analyze-token-usage.mjs` filename fallback in `scripts/analyze-token-usage.ts`.

## [2.20.3] - 2026-11-18

### Removed
- **Web Dashboard, Studio UI & MCP Studio Tool (Feature 128 — Option 2)**: Removed `dashboard.ts`, `dashboard-engine.ts`, `dashboard-page.ts`, `dashboard-snapshot.ts`, `studio-view-renderer.ts` (~102 KB), `webview-studio.ts`, and orphan modules (`command-catalog.ts`, `version-check.ts`, `workflow-state.ts`) along with 10 associated unit/tooling tests and `e2e/dashboard-visualizer.spec.ts`, reducing `packages/create-nexus-devflow/lib/` by `141,609` bytes (`-26.4%`).
- **MCP `devflow_get_studio_html` & CLI `dashboard`/`ui`/`studio`**: Removed `devflow_get_studio_html` from `McpServerEngine` (leaving 11 pure JSON/Text MCP tools), removed `dashboard`/`ui`/`studio` handlers and `--no-open` from `create-nexus-devflow.ts`, and retired `cli/dashboard` from `docs/`.

### Changed
- **Retired-Command Guard & Lite CLI/MCP Surface**: Added an explicit guard in `parseArgs()` so invoking `dashboard`, `ui`, or `studio` fails with guidance to use `nexus-devflow status` or `nexus-devflow mcp` instead of falling through to project scaffolding.
- **Playwright, Architecture Diagram & Docs Alignment**: Removed `webServer: "npm run dashboard"` from `playwright.config.ts`, updated `ROADMAP.md`, `README.md`, `README.th.md`, package READMEs, `docs/index.html`, and regenerated `docs/` (50 pages) plus `docs/diagrams/nexus-devflow-architecture.html` (`9/9` showcase checks) for CLI/MCP-first observability while preserving `run-state.ts`, `status`, `doctor`, `check-gate`, and `report:html`.

## [2.20.2] - 2026-11-18

### Added
- **Zero-Dependency Interactive Checkbox (`promptCheckbox`)**: Added `promptCheckbox()` in `packages/create-nexus-devflow/lib/ui.ts` supporting arrow/`j`/`k` navigation, `Space` toggle, `a` toggle-all, `Enter` confirm, `Esc`/`Ctrl+C` skip with terminal raw-mode/cursor cleanup, and non-TTY fallbacks.
- **Bundled Offline-Safe Extras Skills (`extras/skills/`)**: Updated `prepare-template.ts`, `clean-template.ts`, `package.json` (`files`), and `.gitignore` to package Git-tracked `extras/skills/*` separately from `template/`, plus added `getExtrasSkillCatalog()`, `resolveBundledExtrasSkillDir()`, and `installExtrasSkills()` for instant offline installation and updates.

### Changed
- **Installer/Updater Step `[3/3]` Replaced With Extras Checkbox (Feature 127)**: Removed `Configuring Superpower Community Skills...` (`[Y/n]` batch prompt) from `install` and `update` in `create-nexus-devflow.ts` and replaced it with `[3/3] 🧩 Configuring Extras Skills...` offering the 7 user/team opt-in skills (`setup-tests`, `ci`, `release`, `rollback`, `vendor`, `convert-any-to-md`, `browseros-neo`, hiding maintainer-only `publish-devflow`), pre-checking already-installed skills on `update` without removing unticked skills, skipping cleanly under `--yes`/`--dry-run`/`--json`/non-TTY, and preserving `nexus-devflow skill add --recommended` compatibility.

## [2.20.1] - 2026-11-18

### Added
- **Opt-in `browseros-neo` Team Skill (Feature 126)**: Added custom `extras/skills/browseros-neo/` (`SKILL.md` + `reference/e2e-templates.md`, evolved from `browserclaw`) for BrowserOS neo MCP with `--verify` (E2E Test & Verify) and `--debug` (E2E Debug & Fix Verification) modes, mandatory gitignored `devflow/reports/{run-id}/browser-test-plan.md` + `evidence.md`, and `name_session` traceability to BrowserOS neo video/session replay.
- **Registry & Web Docs for `browseros-neo` and `publish-devflow`**: Registered `browseros-neo` and `publish-devflow` in `KNOWN_SKILL_ALIASES` (`npx nexus-devflow skill add <name>`), restored `extras/skills/publish-devflow/SKILL.md`, and added `docs/commands/browseros-neo/index.html` (51 generated documentation subpages).

### Changed
- **Documentation & Landing Alignment**: Synchronized Opt-in Extensions and 15 Core Skills references across `README.md`, `README.th.md`, `packages/create-nexus-devflow/README.md`, `devflow/workflow.md`, `index.html`, and `docs/` (`getting-started`, `release-readiness`, `command-guide`, `testing`, `workflow-surface-map`), removing hardcoded local MCP endpoint references from `scripts/data/quality-pages.ts`.

## [2.20.0] - 2026-11-17

### Changed
- **Core Skills Consolidation (33 -> 15 Core Skills) (Features 115a–115d)**: Consolidated framework core skills to 15 essential workflows (`onboard`, `overview`, `devflow`, `idea`, `explore`, `discovery`, `feature`, `fix`, `implement`, `check`, `complete`, `audit`, `debug`, `autopilot`, `prototype`) with legacy alias routing in `/devflow` and opt-in Tier-2 Ops / Utility extensions in `extras/skills/` (`setup-tests`, `ci`, `release`, `rollback`, `vendor`, `convert-any-to-md`).
- **Context Trimming & Reference Extraction (Feature 114b)**: Enforced strict instruction size discipline, moved optional procedures to on-demand `reference/` docs, and added cross-skill link validation.
- **Web Documentation Rebuild (`docs/`)**: Regenerated 50 documentation subpages + `docs/docs-search.json`, retired 10 removed command pages, and aligned homepage banners, Getting Started, workflow SVGs, and release notes with the 15 Core Skills architecture.

### Added
- **Adaptive `/feature` & `--preview` / `--check` Gates (Features 114c, 115c)**: Added pre-flight adaptive clarification, read-only `--preview` scope summary, `--check` pre-implementation gate, `when-testable` try proof, and `/implement` interactive step review menu.
- **2-Track `/debug`, YAGNI `/audit`, Unified `/devflow`, Parallel Worktree `/autopilot` (Features 114d, 115c)**: Added symptom/hypothesis 2-track debugging, YAGNI bloat auditing, unified status/doctor/router hub (`/devflow`), and parallel worktree detection + recovery + `--all` continuous execution.

## [2.19.4] - 2026-10-30

### Removed
- **In-IDE Interactive Choice & Predictive Follow-Up Gate (Feature 112 / Fix 113)**: Removed mandatory modal prompting rules, `.agents/rules/interactive-selection.md`, and `devflow/reference/interactive-picker.md`. Removed Directive 7 from `AGENTS.md` and Section 2 of `devflow/context/ai-interaction.md` to restore natural conversational workflow and prevent disruptive modal overlays.

## [2.19.3] - 2026-10-27

### Added
- **In-IDE Interactive Choice & Predictive Follow-Up Gate (Feature 112)**: Enforced a Zero Copy-Paste interaction model across Antigravity IDE and Nexus-DevFlow agents. When formulating decisions, next actions, or anticipated questions, agents automatically invoke the in-app interactive selection modal (`ask_question`) with radio/checkbox choices and integrated write-in feedback.
- **Context-First "Summary First, Modal Second" Protocol**: Mandated that agents always provide a comprehensive, structured markdown summary of completed tasks, test evidence, and diffs in the chat response FIRST, while embedding a concise context snapshot in the modal prompt, ensuring full user clarity before choosing.
- **Workspace & Agent Directives Integration**: Added Directive 7 to `AGENTS.md`, updated `devflow/context/ai-interaction.md` (Section 2), created `.agents/rules/interactive-selection.md`, and published the protocol guide in `devflow/reference/interactive-picker.md`.

## [2.19.2] - 2026-10-27


### Added
- **Thai-First Artifact Standards for Code Modernization**: Enforced mandatory Thai language default (`th`) across all generated analysis artifacts under `analysis/<system>/` (`INTENT.md`, `PREFLIGHT.md`, `ASSESSMENT.md`, `MAP.md`, `RULES.md`, `BRIEF.md`, `PROOF.md`, `DELTA_CATALOG.md`, `SECURITY_FINDINGS.md`, `HARDENING.md`). Technical identifiers (function names, CVE IDs, SQL, Given/When/Then, and Severities) remain in English for precision.
- **Auto-Translation for Existing Artifacts**: Built-in automated translation engine in `/code-modernization` and `/modernize` that detects existing English artifacts in `analysis/<system>/`, translates and updates them into Thai, and re-compiles `REPORT.html` via `build_report.py`.
- **Dedicated Web Documentation Subpage (`/commands/code-modernization/`)**: Added full 59th documentation subpage to the web documentation site (`docs/commands/code-modernization/index.html`) with interactive sidebar navigation, instant search indexing, and 2-stage governance guide.
- **CLI Ingestion Engine Synthesis (`getCodeModernizationMasterSkill`)**: Updated `skill-registry-engine.ts` so that installing or updating `code-modernization` in any project automatically synthesizes the full, rich Master Orchestrator with Thai-first standards and upgrades old stubs.

### Changed
- **Documentation Alignment**: Updated `README.md` and `README.th.md` with detailed Code Modernization guides, Two-Stage Governance (Phase 0–5 Discovery ➔ Phase 6–8 DevFlow TDD Lifecycle), and Python verification engine commands.
- **Test Suite Expansion**: Added unit test assertions in `packages/create-nexus-devflow/test/skill-manager.test.ts` verifying Thai-first directives in installed skills.

## [2.19.1] - 2026-10-27

### Added
- **Anthropic Official Code Modernization Integration (Feature 111)**: Integrated Anthropic's official `code-modernization` plugin (`https://github.com/anthropics/claude-plugins-official`) as a Recommended Third-Party Skill.
- **Master Front-Door Orchestrator Skill (`/code-modernization`, `/modernize`)**: Synthesized cross-IDE orchestrator skill (`.agents/skills/code-modernization/SKILL.md` and `.claude/skills/code-modernization/SKILL.md`) providing an autonomous state machine across 8 modernization phases (`INTENT` ➔ `PREFLIGHT` ➔ `ASSESS` ➔ `MAP` ➔ `RULES` ➔ `BRIEF` ➔ `BUILD` ➔ `VERIFY` ➔ `HARDEN`), removing the need for users to remember 13 individual sub-commands.
- **Monorepo Subdirectory Sparse Ingestion**: Enhanced `skill-registry-engine.ts` to support extracting monorepo subpaths (`plugins/code-modernization`) and copying vendor assets (`scripts/`, `agents/`, `commands/`, `hooks/`) into `devflow/.vendor/code-modernization/`.
- **Python Verification Engine Integration**: Connected Python 3 standard library scripts (`build_report.py`, `proof_pack.py`, `compare.py`, `render_rules.py`) for byte-for-byte comparison and empirical proof generation (`analysis/<system>/REPORT.html`).
- **6 Human Decision Gates**: Embedded interactive user approval checkpoints via `ask_question` for Intent, Rule Validation, Modernization Brief Approval, Target Stack Selection, Behavioral Differences Acceptance, and Security Hardening Sign-off.
- **Framework Update Immunity Shield**: Added `"code-modernization"` to `DEVFLOW_PROTECTED_SKILLS` in `update.ts` to prevent accidental removal during `npx nexus-devflow update`.

## [2.19.0] - 2026-10-19

### Added
- **Comprehensive Delivery Runs Consolidation (Runs 104–110)**:
  - **Feature 110 (Installer Next Steps)**: Cleaned up post-installation next-steps output to keep CLI focused on primary setup actions (`/adopt` & `/onboard`).
  - **Feature 109 (Interactive Installer UX)**: Revamped installer UX, added interactive version transition display (`vX.Y.Z -> vA.B.C`), default `Y` confirmation prompts, and interactive skills onboarding.
  - **Feature 108 (Web Docs Migration)**: Migrated full framework documentation from `devflow/docs/` to static web docs in `docs/` (52 pages) with local search index and zero external CDN dependencies.
  - **Feature 107 (Token & Cost Analytics)**: Added Token Usage & Cost Analytics CLI Tool (`npm run analyze:tokens`, `scripts/analyze-token-usage.ts`) tracking session token economics and USD catalogs (Claude 3.7, Gemini 2.5, GPT-4o).
  - **Feature 106 (5-Tier Test Classification)**: Established 5-Tier Test Classification (Tiers 1–5) and mandatory Acceptance Criteria (`AC-N`) Traceability Matrix Protocol.
  - **Feature 105 (4 Slicing Archetypes)**: Standardized 4 Slicing Archetypes Framework (Skateboard, Facade, Tracer Bullet, Journey) and Assumed Decision Debt governance.
  - **Feature 104 (Skill Token Budgets)**: Introduced Skill Token Budget Guard Linter (`npm run check:budgets`) enforcing strict 32KB/24KB byte ceiling and 400-char description limits.

### Changed
- **Role Profiles Harmonization**: Unified role configurations across Full, Dev, and SA profiles to ensure seamless skill discovery across all AI IDEs.

## [2.18.2] - 2026-10-06

### Fixed
- **Antivirus False Positive Protection for Vendor Skills (Fix #002)**: Excluded exploit PoCs, raw vulnerability payloads, and verification lab scripts during vendor skill ingestion and packaging to prevent endpoint security / antivirus false alarms while preserving defensive remediation and detection capabilities.
- **Git Tag Push Targeting**: Hardened maintainer release process to push only the exact version tag instead of pushing all local git tags (`git push origin <tag>`).

## [2.18.1] - 2026-10-06

### Fixed
- Bundle `/explore` into npm package template: Registered `/explore` in `agent-bundle.manifest.json`, `DEV_ROLE_SKILLS`, `SA_ROLE_SKILLS`, and `FULL_ROLE_SKILLS` so it is packaged into published artifacts.

### Changed
- Default role profile is now `full` (was `dev`): All 33 Core Skills (including SA `/analyze` and `/explore`) and SA workspace folders (`devflow/inbox`, `devflow/analysis`, `devflow/blueprints`) are installed by default on fresh setup.

## [2.18.0] - 2026-10-05

### Added
- New Core Skill `/explore`: Socratic conversational idea and architecture exploration against real codebase without changing files or writing specs.
- Proportional Engineering & Dual Compatibility: Embedded proportional engineering principles into `AGENTS.md`, `devflow/context/coding-standards.md`, and `/doctor` health checks while harmonizing with `ponytail`.
- Upstream reference guides: Integrated `check/reference/guide.md` (`/check guide`) and `setup-tests/reference/browser.md` (`/setup-tests browser`) while maintaining dual compatibility with `/try` and `/browser-tests`.
- Opt-in `.githooks/pre-push` verification hook support in `/ci`.

### Changed
- Dynamic Adapter Reconfiguration in `packages/create-nexus-devflow/lib/update.ts`: Supports adding or switching adapters (`--claude`, `--antigravity`, `--codex`) with Vendor Protection Shield to preserve 16 unique skills and `devflow/.vendor/`.
- Cross-platform Windows path normalization in History/Git with forward slashes.
- Synchronized across 33 Core Skills and both `.agents/` and `.claude/` adapters with zero regressions.

## [2.17.9] - 2026-09-18

### Changed
- **Trim Post-Installation Output**: Removed redundant 11-line recommended third-party skills listing from `printNextSteps()`, keeping post-install/update terminal output focused on primary AI IDE next steps (`/adopt` & `/onboard`).
- **Sequential Test Execution**: Updated package test runner to use `--test-concurrency=1` for reliable Windows testing.

## [2.17.8] - 2026-09-18

### Added
- **Installer UX & Interactive Skills Setup (Feature 109)**: Enhanced `create-nexus-devflow` with clear version transition banners (`vX.Y.Z -> vA.B.C`), single-key confirmation defaults (`[Y/n]`), and interactive multi-select skill installation during fresh onboarding and upgrade flows.
- **Documentation Site Badges**: Added live documentation badges and official web links across English and Thai README files.

## [2.17.7] - 2026-09-17

### Added
- **Token Usage & Cost Analytics CLI Tool** (`npm run analyze:tokens`, `scripts/analyze-token-usage.ts`): Track session token economics across Main Thread vs Subagents, cache hit ratios, and USD pricing catalogs (Claude 3.7, Gemini 2.5, GPT-4o).
- **5-Tier Test Classification & AC Traceability Matrix Protocol**: Structured testing classification across Tier 1 (Pure Logic) through Tier 5 (Docs/Prose) with mandatory `AC-N` test traceability.
- **4 Slicing Archetypes Framework & Assumed Decision Governance**: Standardized slicing patterns (Skateboard, Facade, Tracer Bullet, Journey) and Assumed Decision Debt lifecycle management.
- **Skill Token Budget Guard Linter**: Automated byte ceiling enforcement (32KB/24KB/400-char descriptions) via `npm run check:budgets`.
- **6 New Web Documentation Subpages**: Added `workflow-surface-map` (33 Core Skills map), `skill-selection-policy`, `governance-rules`, `markdown-metadata-contract`, `living-spec-examples`, and `cli/tokens` (58 total documentation pages).

### Changed
- **Web Documentation Consolidation & Workspace Cleanup**: Migrated all framework guides from `devflow/docs/` into `docs/` and completely deleted `devflow/docs/` directory to eliminate sync drift.
- **Interactive System Maps Relocation**: Moved interactive architecture and lifecycle HTML diagrams to `docs/diagrams/`.
- **Playbook Protocol Path Alignment**: Updated contextual help playbooks protocol to write to `devflow/reference/playbooks/`.

## [2.17.6] - 2026-09-17

### Changed
- Synchronize full 52-page documentation site, responsive diagrams, instant search & delivery runs 088-103

## [2.17.5] - 2026-09-14

### Fixed
- **Clean Installer Footprint (Fix 087)**: Excluded transient `devflow/runs/` and scratch directories from client installation packages to prevent empty residue folders during fresh installs.

## [2.17.4] - 2026-09-14

### Changed
- Align workflow prompts with configured review cadence, task-isolated context, and authorized implementation scope.
- Load Help and diagram references on demand and separate lexical routing checks from behavioral observations.

### Fixed
- Correct diagram output checklist links and add nested-link regression coverage across both adapters.

### Known limitations
- Q-002: routine diagram generation can bypass marker-selected profile resolution in a fresh session; tracked in the task 086 archive.

## [2.17.3] - 2026-09-11

### Changed
- Establish clean starter devflow workspace and empty directory hygiene

## [2.17.2] - 2026-09-11

### Changed
- Rollback to feature 087 with legacy DevFlow 3-pillars structure

## [2.16.4] - 2026-09-10

### Changed
- **CLI Discovery Commands Alignment**: Updated CLI discovery command mappings to use the unified `nexus-devflow` wrapper executable.
- **Recommended Skills Catalog Refinement**: Streamlined third-party skills recommendations in dashboard snapshot generator and documentation.
- **Documentation Updates**: Updated English and Thai README guides with latest command invocations and skill aliases.

## [2.16.3] - 2026-09-10

### Added
- English JIT reference guides for root-cause tracing, defense-in-depth, condition-based waiting, TDD anti-patterns, and two-stage review.
- Debugging 3-Strike Architecture Review Rule and implementation Iron Law with RED/GREEN verification guidance.

### Changed
- Synchronize reference guides across Codex and Claude adapters and validate required guide files.
- Update English/Thai READMEs, the usage manual, and quickstart with guide selection, examples, and review boundaries.

## [2.16.2] - 2026-09-09

### Changed
- Shorten third-party skill installation commands to npx nexus-devflow

## [2.16.1] - 2026-09-09

### Changed
- **Visual Design & Typography**: Standardized Paper/Ink light theme playbooks, Thai diagram typography, and English agent prompts.

## [2.16.0] - 2026-09-09

### Changed
- **Unscoped CLI Packages**: Migrated CLI packaging to unscoped `nexus-devflow` & `create-nexus-devflow`.
- **YAGNI Architecture Governance**: Added Ponytail YAGNI complexity reduction skill and expanded recommended third-party catalog.

## [2.15.3] - 2026-09-08

### Added
- **Archify Diagramming Engine**: Implemented Archify diagramming tool with offline font embedding and repository evidence validation.

## [2.15.2] - 2026-09-08

### Changed
- **Skill Core Consolidation (#082)**: Consolidated 9arm-skills into DevFlow core (`/debug`, `/audit`, `/status`, `/complete`) and purged extension directory.

## [2.15.1] - 2026-09-08

### Changed
- **Headless Ticket Ingestion (#081)**: Added support for headless ticket ingestion and unified debug skill while purging legacy vendor trees.

## [2.15.0] - 2026-09-07

### Added
- **Web Dashboard Modernization**: Modernized Web Dashboard with Dynamic Archify Visualizer, Recommended Skills catalog, and Playwright E2E test harness.

## [2.14.0] - 2026-09-07

### Added
- **Archify & Diagram-Design Skill Suites**: Integrated visual architecture, state machine, and interactive sequence diagram generators with automated testing suites and renderer pipelines.
- **Repository Documentation Architecture Restructuring**: Consolidated all framework specifications, contracts, and guides into `devflow/docs/` (`USAGE.md`, `quickstart.md`, `governance-rules.md`, `manual-review-workflow-spec.md`, `markdown-metadata-contract.md`, `skill-selection-policy.md`, `release-process.md`, `diagrams/`, `examples/`).
- **Enhanced Documentation Contract Scanner**: Added `devflow/docs/` target scanning to `scan-doc-contract` tooling command and updated framework static validation suite.
- **Documentation Hygiene & Cleanup**: Removed obsolete v2.6.0 documents and relocated project branding to `assets/logo-nexus-devflow.png`.

## [2.13.0] - 2026-09-07

### Changed
- Release v2.13.0: Consolidate 6 Deep Architectural Engines (ADR-0001 - ADR-0006) and Matt Pocock AI-Engineering Flows

## [2.12.4] - 2026-09-07

### Added
- **DevFlow Internal Development Files Hygiene, Git Ignore Hardening, and Client Repo Isolation (074)**:
  - **Git Ignore Hardening**: Added `devflow/inbox/*/raw/*`, `devflow/inbox/raw/*`, `devflow/analysis/*`, `devflow/scratch/*`, and `evals/results/` to `.gitignore` to prevent raw client documents, secrets, and transient analysis files from being tracked or committed.
  - **Packaging Sanitization Engine (`prepare-template.ts`)**: Implemented `matchesPrefix` helper to strictly exclude development and transient folders (`inbox`, `analysis`, `scratch`, `tmp`, `temp`, `brainstorm`, `reports`, `research`, `prototypes`, `evals`, `.nexus`) from the `@jakkrichm/create-nexus-devflow` template.
  - **Automated Packaging Test Suite**: Added `packages/create-nexus-devflow/test/prepare-template.test.ts` to enforce template hygiene and ignore rules before publishing.
  - **Enhanced Client Visibility & Local-Only Workflow**: Updated Step 6 in `onboard` and Step 5 in `adopt` (both `.agents/` and `.claude/`) with comprehensive `.gitignore` rules for Committed and Local-Only (Zero-Visibility) modes, along with safe `git rm --cached -r` guidance.

## [2.12.3] - 2026-09-07

### Added
- **Upstream AI Blueprint v1.5.4 – v1.6.0 Synchronization (073)**:
  - **Automatic Independent Review (`review.independentExecution: "automatic" | "manual"`)**: Automatic spawning of isolated child subagent with clean checkpoints for independent code audits. Receipts recorded in `review.md` and `devflow/history/` with metadata (`Requested execution`, `Actual execution`, `Reviewer context: fresh subagent` vs `fresh session`).
  - **Sensitive-Domain Quality Gates Defaults**: `qualityGates.regular.independentReview` and `qualityGates.continuous.independentReview` default to `when-sensitive` (triggers on auth, secrets, payments, destructive operations, deployment boundaries).
  - **Post-Implementation Code Walkthroughs**: Optional read-only architecture and code walkthrough offering at the end of `/implement` and `/autopilot`.
  - **Hardened Status & Strict Spec Heading Contracts**: Enforced strict `# Feature: <title>`, `# Fix: <title>`, `# Rollback: Feature <id> - <title>` heading parsing in `current-work.ts` and `status.ts` to prevent false dashboard attention states.
  - **Sortable Findings & Active Roadmap Focus**: Dashboard engine enhancements supporting sortable findings tables and focused roadmap view.

## [2.12.2] - 2026-09-04

### Added
- **Upstream AI Blueprint v1.5.3 Synchronization (072)**:
  - **Manifest-Aware Adapter Selection in Onboard (`/onboard`)**: Preflight inspection (`devflow/.state/manifest.json` / `.nexus/nexus-devflow.json`) to read user's chosen `adapters` list as authoritative source of truth. Prevents AI from assuming all tools sharing `.agents/` (Codex, Antigravity, GitHub Copilot, OpenCode) were selected and eliminates repeated adapter confirmation prompts.
  - **10th E2E Autonomous Agent Scenario (`scripts/e2e/scenarios/adapter-selection.ts`)**: Full-flow autonomous agent test scenario validating that Onboard preserves Claude and Codex manifest selection without relabeling shared tree as all adapters.
  - **Static Contracts & Framework Verification**: Added `authoritative installer selection`, `does not mean all four tools were selected`, and `point to /doctor instead of guessing` contracts in `agent-bundle.manifest.json` and synchronized across `.agents/` and `.claude/` adapters.

## [2.12.1] - 2026-09-03

### Added
- **Upstream AI Blueprint v1.5.2 Synchronization (071)**:
  - **Unborn Repository Onboarding (`/onboard`)**: Pre-flight inspection (`git rev-parse --verify HEAD`) to detect uncommitted repositories, automatically building safe application scaffold candidate and prompting for initial commit (`chore: scaffold application`) to establish default branch (`main`).
  - **Setup-Branch Baseline Finalization (`/overview`)**: Support for finalizing DevFlow baseline directly from a dedicated setup branch (e.g. `feature/devflow-plans`), fast-forward merging into `main` (`git merge --ff-only`), and automatically deleting setup branch locally with zero remote push exposure.
  - **9th E2E Autonomous Agent Scenario (`scripts/e2e/scenarios/unborn-onboarding.ts`)**: Full-flow agentic scenario testing unborn repo initialization, onboarding, and baseline finalization.
  - **Static Contracts & Verification Parity**: Synchronized verification contracts in `agent-bundle.manifest.json` and `scripts/validate-framework.ts`.

## [2.12.0] - 2026-09-03

### Added
- **32nd Core Skill: SA Analyze Command Engine (`/analyze`)**:
  - Unified System Analyst requirement ingestion, multi-format doc parsing (PDF, Word, Excel, text, images), codebase impact scan, and Socratic clarification checklist.
  - Requirement analysis artifacts saved in `devflow/analysis/{ANA-ID}/analysis.md`.
- **Role-Based Profiles & Dynamic Activation**:
  - Support for SA (System Analyst), QA, Dev, and Lead roles with contextual skill recommendations and persona framing.
- **Upstream AI Blueprint v1.5.0 – v1.5.1 Synchronization**:
  - Hardened Run-State Engine (`run-state.mjs`) with atomic state updates, symlink guard, and schema v1 validation.
  - On-Demand context loading conventions to optimize token efficiency.

## [2.11.1] - 2026-09-03

### Changed
- Prune studio reference artifacts and cleanup reference directory (069)

## [2.11.0] - 2026-09-02

### Added
- **Full Upstream AI Blueprint v1.3.0 – v1.4.1 Synchronization**:
  - **Planning Baseline Commit (`/overview`)**: Automatic initial planning checkpoint commit (`chore: establish DevFlow project baseline`) after overview approval before starting Feature 1.
  - **Overview Compactness Guard (20KB)**: Enforces `project-overview.md` to remain under 20,000 bytes with doctor health warnings and hard-stop in `/feature`.
  - **Lean Workflow Defaults & Onboarding Presets**: Defaults to `stepReview: "feature"` and `checkpointCommits: "disabled"` with Efficient / Guided / Custom selection during onboarding.
  - **Skill Description Budget (<= 400 chars)**: Compacted frontmatter descriptions across all 31 Core Skills to minimize AI prompt overhead.
  - **Complete Intent Routing Evals Suite (`evals/routing/`)**: Expanded routing test cases to all 38 skills (152 test cases with 100% Rank 1 match accuracy).
  - **Live-Agent E2E Test Harness (`scripts/e2e/`)**: Autonomous headless AI test runner with 8 boundary and safety scenarios.
  - **Upstream Drift Monitor (`scripts/check-upstream-drift.ts`)**: Automated radar tracking Upstream AI Blueprint release tags, commits, and skill parity.
  - **Sandbox Scaffolding Automation (`scripts/scaffold-sandbox.ts`, `scripts/clear-sandbox.ts`)**: Isolated test harness for validating `@jakkrichm/create-nexus-devflow` overlay installations.
  - **Context Efficiency Benchmark (`benchmarks/context-efficiency.md`)**: Empirical documentation of 36%–55% token reductions and context window optimization.

## [2.10.3] - 2026-09-01

### Changed
- Release v2.10.3: Standardize BugHunter skill instructions to English with [devflow] prefix and central config artifact integration

## [2.10.2] - 2026-09-01

### Changed
- Release v2.10.2: Bundle BugHunter master skill as 31st Core Skill with pre-flight check and graceful knowledge base installation guidance

## [2.10.1] - 2026-09-01

### Changed
- Release v2.10.1: BugHunter master skill, compound vendor sync engine, and 9arm-skills suite refresh

## [2.10.0] - 2026-09-01

### Added
- **Synchronized with Upstream AI Blueprint v1.1.0 & v1.2.0**:
  - **30th Core Skill: Browser Tests (`/browser-tests`)**: Added repository-owned browser test harness configuration preferring Playwright (`@playwright/test`) and seamless hybrid integration with MCP `browseros-neo` (`http://127.0.0.1:9010/mcp`) for live interactive visual QA and screenshot capture.
  - **Independent Review Engine (`lib/review.ts`)**: Cryptographically bound 2-session independent audit handoffs (`/audit independent current`), checking target commit SHA, merge base, SHA-256 spec hash, reviewer adapter/model, and 4-lens audit receipts.
  - **Independent Review Quality Gate**: Added `"independentReview": "manual" | "when-sensitive" | "always"` policy under `qualityGates.regular` and `qualityGates.continuous` in `devflow/config.json` and `project-config.ts`.
  - **Task-Isolated Review Receipts (`devflow/context/{xxx-slug}/review.md`)**: Fully adapted independent review tracking into Nexus-DevFlow's Pure Task-Isolated Living Spec architecture.
  - **Enhanced Verification Engine (`/check`, `/try`, `/complete`, `/doctor`, `/audit`, `/status`)**: Updated all core delivery skills to enforce independent review receipts and leverage dual-layer browser testing.

## [2.9.5] - 2026-08-31

### Changed
- Release v2.9.5: Maintainer release workflow and refreshed recommended skills

## [2.9.4] - 2026-08-31

### Added
- **Unified Third-Party Skills Installation (`skill add --recommended`)**: One-shot batch installation of all 8 recommended community skills across 3 repositories (`archify`, `diagram-design`, `9arm-skills`) into `.agents/` and `.claude/` adapters.
- **Recommended Skills Upstream Updater (`skill update --recommended`)**: Pulls latest upstream git changes for all recommended community skills, refreshes adapter files, updates timestamps and versions in `.nexus/nexus-devflow.json`, and outputs structured status summary.
- **CLI Subcommand Aliases**: Added friendly aliases `nexus-devflow skill add-recommended` and `nexus-devflow skill update-recommended` alongside `--preset recommended`.
- **Documentation & Guides**: Updated `README.md` and `README.th.md` with one-shot command callouts and usage recommendations.

## [2.9.3] - 2026-08-28

### Added
- **Archify Technical Diagramming Integration (`/archify`)**: Integrated `tt-a1i/archify` engine supporting interactive, verifiable technical architecture, workflow, dataflow, sequence, and lifecycle diagrams with responsive SVG rendering, dark/light theme switching, route probes, reach analysis, and trace motion.
- **Interactive System & Lifecycle Maps (`docs/diagrams/`)**: Generated showcase-validated interactive maps for Nexus-DevFlow System Architecture and 4-Stage Task-Isolated Living Spec Lifecycle.
- **Recommended Third-Party Skills Documentation**: Added comprehensive extension tables with direct CLI installation commands for all 8 supported community skills (`archify`, `diagram-design`, `debug-mantra`, `post-mortem`, `qwen-agent`, `scrutinize`, `management-talk`, `qwenchance`) to `README.md` and `README.th.md`.

## [2.9.2] - 2026-08-28

### Added
- **Third-Party Skill Update Engine (`nexus-devflow skill update`)**: Added `updateThirdPartySkills` supporting `nexus-devflow skill update [name]` and `nexus-devflow skill update --all` to automatically re-fetch latest skill definitions from original Git / local sources, update manifest timestamps and metadata, and synchronize `.agents/` and `.claude/` adapters.

## [2.9.1] - 2026-08-28

### Added
- **Nested Multi-Skill Repository Discovery**: Recursive directory scanner (`discoverSkillsInDirectory`) up to depth 5 to discover all valid skills located inside arbitrary category folders (e.g. `skills/engineering/` and `skills/productivity/` in `thananon/9arm-skills`).
- **Targeted Skill Installation (`--name <skill-name>`)**: Support installing a specific skill from a multi-skill repository or bundle.
- **Batch Multi-Skill Installation (`--all`, `--all-skills`)**: One-command installation and registration of all discovered skills from a multi-skill bundle into both `.agents/skills/` and `.claude/skills/`.
- **Friendly Multi-Skill Ambiguity Guidance**: When multiple skills are found in source without a target name, CLI lists all available skills and suggests `--name` or `--all`.

## [2.9.0] - 2026-08-28

### Added
- **Dashboard Activity State Contract (`devflow/.state/run.json`)**: Real-time activity state engine tracking running commands, boundary modes, progression status, and automatic stale-activity calculations (> 1h).
- **First-Action Activity Protocol**: Standardized first-action activity reporting across tracked skills before project inspection or tool execution.
- **Local Checkout Linking (`scripts/link-local.ts`)**: Built-in `npm run link:local` and `unlink:local` scripts allowing local repository linking and global CLI testing without publishing.
- **Dynamic Package Root Resolution (`findPackageRoot`)**: Robust parent search for `package.json` ensuring CLI works seamlessly from source checkouts.
- **Onboarding Marker Sentinel**: Added `<!-- devflow:onboarding-required -->` sentinel in `AGENTS.md` and automated status check directing fresh scaffolds to `/onboard`.

### Changed
- **Rollback & Implementation Safeguards**: Hardened `/rollback` and `/implement` with full 40-character SHA verification, ancestor check against `HEAD`, and strict merge-commit blocking to prevent history corruption.
- **Findings Persistence Safety**: Guarded `/complete` from archiving or deleting `fixed` findings until explicitly audited and closed by `/audit`.
- **Synchronized with Upstream AI Blueprint v1.0.0 & v1.0.1 baseline**.

## [2.7.0] - 2026-08-26

### Added
- **Deterministic Project Configuration Engine (`devflow/config.json`)**: Machine-readable configuration controlling workflow review strictness, checkpoint commits, branch naming prefixes, verification logic, regular/continuous quality gates (audit, check, tryGuide), and continuous loop limits.
- **Autonomous Continuous Mode (`/continuous`)**: 29th bundled Core Skill for autonomous serial multi-feature delivery loops with local branch isolation, quality gatekeeper enforcement, and safe squash-merges.
- **29 Core Skills Architecture**: Expanded canonical core skill inventory from 28 to 29 across `.agents` and `.claude` adapters.

### Changed
- Integrated `readProjectConfig` into `status`, `doctor`, and `dashboard` to report active workflow configuration and quality gate rules.
- Synchronized with AI Blueprint Upstream v0.14.0 baseline.

## [2.6.2] - 2026-08-26

### Changed
- Purged legacy Deep Track numbered stage artifacts (00-70) across all scripts, test suites, and documentation.
- Enhanced idle status detection and gatekeeper fallback resolution in `@jakkrichm/create-nexus-devflow`.
- Removed standalone upstream monitor flow and legacy upstream tracking contracts.

## [2.6.1] - 2026-08-26

### Added
- Single Living Spec Model (DevFlow 2.6.x) with Multi-Run active context isolation.

## [2.6.0] - 2026-08-25

### Added
- Canonical ordered inventory for 28 bundled Core Skills shared by validation and package generation.
- Automated tests for manifest validation, adapter parity, local-extension classification, and documentation-count drift.

### Changed
- Package generation now includes only allowlisted Core Skills and excludes workspace-local extensions.
- Public EN/TH guides now document the current Single Living Spec lifecycle, Dual-Axis `/check`, six-phase `/debug`, and Deep Modules guidance consistently.
- Static and package smoke verification now prove exact Core Skill inventory integrity across `.agents` and `.claude` adapters.

## [2.2.1] - 2026-08-24

### 🔍 Unified Discovery Engine (`/discovery`) & Socratic Alignment (`/grill`)

#### Added
- **Unified `/discovery` Dual-Mode Engine**:
  - Consolidated `00-explore` and `discovery` into a single, seamless entry point.
  - **Macro Project Mode**: Invoked without arguments or `--project` to conduct product roadmap discovery and draft `project-plan.md` & `build-plan.md` before `/overview`.
  - **Micro Feature Mode (Stage 00)**: Invoked with a feature title, request, or `IDEA-xxx` to explore problem space, evaluate feasibility across 5 lenses (Brainstorm, Research, PRD, Bug Triage, Grill), and produce `devflow/discoveries/{DISC-ID}/discovery.md` with explicit Proceed/Defer/Reject decisions before `10-define`.
- **Socratic Alignment Companion Skill (`/grill` / `/align`)**:
  - Added codebase-grounded interactive interview loop to stress-test designs and eliminate ambiguity before speccing.
  - Added lazy inline persistence for project domain terminology in `devflow/context/glossary.md`.
  - Added Architecture Decision Records (ADRs) generation under `devflow/decisions/ADR-xxx-{slug}.md` for durable architectural governance.
  - Integrated as **Lens 5** within `/discovery`.

#### Changed
- **Consolidated Deep-Track Lifecycle**:
  - Standardized Deep-Track 8-step pipeline to: `discovery ➔ 10-define ➔ 20-spec ➔ 30-plan ➔ 40-execute ➔ 50-verify ➔ 60-report ➔ 70-deliver`.
  - Removed obsolete `.agents/skills/00-explore` and `.claude/skills/00-explore` skill directories.
  - Updated CLI tools, status inspection, manifest, maintainer scripts, and documentation across all adapters to use `discovery`.
  - Added backward-compatible fallback parsing for legacy `00-explore.md` artifacts in `devflow/discoveries/`.

## [2.2.0] - 2026-08-24

### 🔄 Upstream AI Blueprint v0.13.0 Sync & Multi-Adapter Expansion

#### Added
- **OpenCode AI Tool Adapter Support (`050-sync-upstream-adopt-visibility-and-opencode`)**:
  - Added `opencode` adapter choice and sharing rules with `.agents/skills/` and `.claude/skills/` without duplicate skill trees.
  - Added CLI flags `--opencode` and `--all` to installer.
  - Added interactive multi-select checkbox prompt for flexible adapter selection during `create-nexus-devflow` installation.
- **Adopt & Onboard DevFlow Visibility (Step 5/6)**:
  - Added interactive choice between `1. Commit DevFlow workflow files` and `2. Keep DevFlow workflow files local` (`.gitignore`).
  - Added Guarded Untracking safety check prompting before running `git rm --cached` on previously tracked workflow files.
  - Ensured `AGENTS.md` remains public-safe in local-only mode.
- **Doctor Diagnostics for Visibility & OpenCode**:
  - Enhanced `/doctor` to verify ignored local-only files on disk, detect tracked files in local-only mode, and inspect OpenCode adapter health.
- **Upstream Baseline Update**:
  - Updated tracking SHA to `0b65166` (AI Blueprint v0.13.0).

## [2.1.0] - 2026-08-23

### 🚀 Enterprise Agentic Architecture Release (Phases 1–7 Evolution)

#### Added
- **Multi-Agent Swarm Orchestrator & Semantic Code Graph RAG (`048-multi-agent-swarm-and-code-graph-rag`)**:
  - `lib/swarm-orchestrator.ts`: Developed Role-based Swarm Engine allocating tasks across `👑 Lead Architect`, `👨‍💻 Coder Specialist`, `🕵️ QA Verifier`, and `🛡️ Security Auditor` with parallel group dispatch.
  - `lib/code-graph.ts`: Developed In-Memory AST Dependency Graph indexer parsing module imports/exports and computing deterministic **Blast Radius** (Direct & Transitive Dependents) with Impact Scores (`LOW`, `MEDIUM`, `HIGH`, `CRITICAL`).
  - Added CLI subcommands `nexus-devflow swarm [--json]` and `nexus-devflow graph [--file <path>] [--json]`.
  - Added MCP tools `devflow_swarm_plan` and `devflow_query_code_graph`.

- **IDE Native Extension & Interactive Webview Studio (`047-ide-native-extension-webview-studio`)**:
  - `lib/webview-studio.ts`: Built a self-contained, zero-dependency HTML/CSS/JS 3-Pillars Kanban Studio (Ideas Inbox, Active Living Spec, History Archives) with dynamic Gatekeeper status, Git Drift indicator, and Interactive Quick Action bar with click-to-copy / IDE terminal dispatch.
  - `lib/ide-extension.ts`: Created typed VS Code & Google Antigravity IDE Extension manifest generator (`package.json`) contributing Webview views and commands.
  - Added CLI subcommand `nexus-devflow studio [--json]` and MCP tool `devflow_get_studio_html`.

- **Git Diff Drift Reconciler & Self-Healing State Engine (`046-git-diff-drift-reconciler`)**:
  - `lib/drift-reconciler.ts`: Built Git diff drift analyzer classifying Undocumented, Phantom, and Matched files, plus Stage Drift.
  - Added self-healing engine auto-syncing living spec files list non-destructively and healing `current-stage.md`.
  - Added CLI subcommands `nexus-devflow drift [--json]` and `nexus-devflow reconcile [--fix] [--json]`.
  - Added MCP tools `devflow_detect_drift` and `devflow_reconcile_state`.

- **Just-In-Time (JIT) Dynamic Context Slicing Engine (`045-jit-dynamic-context-slicing-engine`)**:
  - `lib/context-slicer.ts`: Implemented stage-aware markdown context slicer reducing token consumption by 60–70% for `/implement`, `/check`, and `/00-explore`.
  - Added CLI subcommand `nexus-devflow slice --stage <stage> [--max-tokens <N>] [--json]`.
  - Added MCP tool `devflow_get_sliced_context`.

- **Branch-Scoped Context Isolation & Dynamic Router (`044-branch-scoped-context-isolation`)**:
  - `lib/branch-context.ts`: Engineered isolated context routing under `devflow/context/<branch>/` allowing seamless concurrent delivery runs across separate Git branches.
  - Added auto-cleanup upon `/complete` and fallback to default `devflow/context/`.

- **Model Context Protocol (MCP) Server Hub (`043-devflow-mcp-server-hub`)**:
  - `lib/mcp.ts`: Implemented full JSON-RPC 2.0 MCP server over StdIO exposing 12 typed tools for AI agents.
  - Added CLI subcommand `nexus-devflow mcp`.

- **Automated Quality Gatekeeper & Pre-commit Hook Integration (`042-quality-gatekeeper-and-precommit-hooks`)**:
  - `lib/gatekeeper.ts` & `lib/git-hooks.ts`: Added Hard Quality Gatekeeper blocking commits/merges on unchecked tasks, failing tests, or P0/P1 blockers.
  - Added CLI subcommands `nexus-devflow check-gate [--strict]` and `nexus-devflow hook install/uninstall [pre-commit|pre-push]`.
  - Added MCP tool `devflow_evaluate_gate`.

## [2.0.27] - 2026-08-22


### Added
- **Unified Dual-Track Root Switch & Priority-Aware Reader (`041-unified-track-root-switch`)**: Set `devflow/context/current-stage.md` as the authoritative source of truth for `Track: fast | deep | idle`, resolving status split-brain between AI suggestions and CLI/Dashboard next actions.
- **Context Auto-Sync & Auto-Detect Fallback**: Added auto-detection fallback in `readCurrentWork` to seamlessly switch tracks when active work files exist even if `current-stage.md` is idle.
- **Dashboard Track Auto-Focus & Active Tab Badge**: Added automatic tab switching to active track from `workflow.track` with a pulsing `● ACTIVE` badge indicator.
- **Authoritative Next Action for Complete Stage**: Enhanced `selectNextAction` and `selectCompletion` to recognize passed verification and transition to `/complete` smoothly.

## [2.0.26] - 2026-08-22

### Added
- **Dashboard Mockup & Blueprint Theme Parity (`040-dashboard-mockup-parity`)**: Redesigned Web Dashboard UI to achieve full visual and structural parity with Blueprint reference mockup (`#071626` navy grid theme, semantic color accents, card spacing, and clean responsive hierarchy).
- **Interactive Dual-Track Visualizer**: Integrated dynamic stage pipelines for Fast-Track (4 stages) and Deep-Track (8 stages) with deterministic state rendering (`done`, `active`, `pending`).
- **Quick Commands Tooltip & Interactive Copy**: Added accessible hover and keyboard focus tooltips with skill descriptions, along with one-click copy-to-clipboard functionality and visual `Copied!` feedback.
- **Dedicated Dashboard Snapshot Backend (`/api/dashboard`)**: Implemented `/api/dashboard` composing live workflow state, history records, doctor checks, discoveries, package version status, command catalog, and adapter health, while retaining backward compatibility for `/api/status`.

## [2.0.25] - 2026-08-22

### Added
- **Update Backup & Safety Rollback Engine**: Added automatic backup of replaced/removed files and manifest metadata to `.nexus/backups/{timestamp}-{prevVersion}-to-{nextVersion}-{hash}/` upon `applyPreparedUpdate` in `packages/create-nexus-devflow/lib/update.ts`.
- **Backup Metadata (`backup.json`) & Control GitIgnore**: Added `backup.json` recording `fromVersion`, `toVersion`, `replaced`, and `removed` lists, as well as automatic `.nexus/.gitignore` writing for `backups/` and `staging/`.
- **Atomic Rollback Mechanism**: Added automatic rollback recovery if file writing fails mid-update, restoring original files from backup directory.

## [2.0.24] - 2026-08-21

### Added
- **Unified Document Converter Skill (`convert-any-to-md`)**: Integrated a single consolidated skill in `.agents/skills/convert-any-to-md/` and `.claude/skills/convert-any-to-md/` for converting Excel (`.xlsx`), PDF (`.pdf`), Word (`.docx`), and Plaintext (`.txt`, `.csv`, `.log`, `.json`, `.yaml`, etc.) documents into clean Markdown.
- **Embedded Image Extractor Engine (`convert_any_to_md.py`)**: Added a Python conversion engine with automatic format detection, per-sheet image extraction for Excel, per-page appendix images for PDF, ZIP media extraction for Word, and folder batch processing (`--recursive`).
- **Default Reference Destination (`devflow/reference/`)**: Set default output directory to `devflow/reference/` for seamless integration into DevFlow workflow and reference library.

### Changed
- **AI Blueprint Upstream v0.11.1 Sync**: Synced Dashboard UI accessibility improvements (ARIA attributes `aria-live`, `aria-label`, `role="progressbar"`), Project Health summary calculation, Active Build item progress status ("Current: xxx"), Connected server indicator label, and CSS hydration animation from AI Blueprint v0.11.1 (`d8e6700`).

## [2.0.23] - 2026-08-21

### Added
- **Fast-Track & Flow Icons in QuickPick & Status Bar**: Added Fast-Track commands (`/feature`, `/fix`, `/implement`, `/check`, `/complete`), Deep-Track stages, and Utilities into 3-category QuickPick layout with stage icons.
- **Stage Icons & Track Mode Logic**: Enhanced `scripts/summarize-run-status.mjs` with `stageIcons` dictionary and `trackMode` (`Fast-Track` vs `Deep-Track`) detection.
- **Live Dashboard Micro-Animations & State Diffing**: Added CSS pulse animations, JS DOM state diffing, reduced motion accessibility, and visual feedback for live stage updates.
- **AI Blueprint Upstream v0.11.0 Sync**: Synced GitHub Copilot adapter tooling and updated Live Dashboard UI baseline from AI Blueprint upstream.

### Fixed
- **Dashboard CSS Transform Animations**: Fixed transform scaling animations for `.live-dot` and status pills by setting explicit `display: inline-block`.

## [2.0.22] - 2026-08-21

### Added
- **Interactive Terminal Spinner**: Added zero-dependency smooth terminal spinner animation during project inspection, file overlay, update, and uninstall operations.
- **Enhanced ANSI Styling**: Colorized CLI headers, parameters, file counts, and command suggestions with bold bright cyan, green, and dimmed accents.

### Changed
- **Concise Onboarding Guide**: Streamlined post-install Next Steps to focus strictly on project baseline setup (`/adopt` for existing projects, `/onboard` for fresh projects) with clean unnumbered list.

## [2.0.21] - 2026-08-21

### Changed
- **Lean Skills Architecture (28 Core Skills)**: Streamlined multi-agent skills from 81 down to 28 core skills across Fast-Track (5), Deep-Track (8), and Companion Tools & Gates (15), eliminating bloated/redundant cheatsheet skills.
- **In-Flow Best Practices Consolidation**: Absorbed Conventional Commits, SemVer calculation, Keep a Changelog updates, and PR templates into `complete` and `70-deliver`; Brainstorming Matrix and Empirical Research into `00-explore`; and 9arm Scrutinize QA and Security Review into `check` and `50-verify`.
- **Enriched Coding Standards**: Added Deep Module Architecture, Code Simplification rules, API Boundary Stability, and Safe Database Migration standards to `devflow/context/coding-standards.md`.
- **Multi-IDE Adapter Parity**: Synced `.agents/skills/` (Codex/Antigravity) and `.claude/skills/` (Claude Code) with 100% 1:1 parity.

## [2.0.17] - 2026-08-20

### Added
- **Clean Eject & Uninstall Subcommands (`nexus-devflow uninstall` / `nexus-devflow eject`)**: Standalone CLI utility to completely remove all DevFlow files (`devflow/`, `.agents/`, `.claude/`, `.nexus/`, `AGENTS.md`, `CLAUDE.md`) from a codebase without touching user application code.
- **Safety Flags & Automation Controls**: Added `--dry-run` to preview deleted items, `-y`/`--yes`/`-f`/`--force` for non-interactive execution, `--keep-history` to preserve run archives, and `--json` structured output.
- **Core Uninstall Module & Test Suite**: Added `packages/create-nexus-devflow/lib/uninstall.ts` with 5 new unit tests in `test/uninstall.test.ts` (bringing total unit tests to 20/20 passing).

## [2.0.16] - 2026-08-20

### Added
- **Native Status CLI (`nexus-devflow status` / `create-nexus-devflow status`)**: Standalone terminal status inspection utility displaying project metadata, progress of living spec and active delivery runs, findings blocker detection (`P0`/`P1`), git status and remote divergence, and automated next action recommendation.
- **Machine-Readable JSON Output (`--json`)**: Added `--json` flag to `status` command for automated CI/CD pipeline checks and external tooling integration.
- **Core Status Inspection Libraries (`packages/create-nexus-devflow/lib/`)**: Added TypeScript modules for project root auto-detection (`project-root.ts`), metadata and adapter discovery (`project-metadata.ts`), findings ledger parser (`findings.ts`), git status reader (`git-status.ts`), and current work progress tracker (`current-work.ts`).
- **Comprehensive Status Unit Test Suite**: Added 15 unit tests across `test/project-root.test.ts`, `test/project-metadata.test.ts`, `test/git-status.test.ts`, `test/findings.test.ts`, and `test/status.test.ts`.

### Changed
- **Synced AI Blueprint Upstream Baseline**: Updated `.nexus/upstream-ai-blueprint.json` tracking commit to `c394e3b` (v0.9.1).

## [2.0.15] - 2026-08-20

### Added
- **Dual-Track Delivery Model**: High-velocity Fast-Track (4 Steps: `/feature`, `/fix` ➔ `/implement` ➔ `/check` ➔ `/complete`) with Single Living Spec (`spec.md`) alongside Deep-Track (8 Steps: `00-explore` ➔ `70-deliver`) for architectural epics.
- **Dedicated Fast-Track Skills (`feature`, `fix`)**: Separate canonical commands for new feature specs and bugfix specs to prevent command collisions.
- **Quick Idea Capture Inbox (`/idea`)**: Quick capture tool with AI feasibility and value enrichment storing to `devflow/ideas.md`.
- **Standalone HTML Dashboard Command (`/report:html`)**: Dedicated interactive single-file HTML report generator on demand.

### Changed
- **Renamed Deep-Track Step 40 to `40-execute`**: Cleared naming ambiguity between Fast-Track `/implement` and Deep-Track `40-execute`.
- **Updated Documentation & Guides**: Complete website overhaul (`website/src/content/docs/`), `README.md`, and `README.th.md` with Dual-Track guidance.

## [2.0.14] - 2026-08-20

### Added
- **Centralized AI Blueprint Upstream Monitor**: Moved and installed the automated AI Blueprint Upstream Monitor workflow (`.github/workflows/check-upstream.yml`) in `nexus-devflow`. Includes `scripts/upstream-monitor.ts`, `scripts/update-upstream-issue.ts`, tracking metadata in `.nexus/upstream-ai-blueprint.json`, and maintainer skill `sync-upstream`.
- **TypeScript Architecture & Dist Pipeline**: Upgraded installer package `@jakkrichm/create-nexus-devflow` to TypeScript with compilation pipeline (`tsconfig.json`, `dist/bin/create-nexus-devflow.js`, `lib/update.ts`, `scripts/prepare-template.ts`).
- **Robust Multi-lane Verification Gate**: Root `npm run check` with full TypeScript typechecking (`tsc --noEmit`), TF-IDF skill routing evaluations (`scripts/evals/routing.ts`), installer unit tests, and packed tarball smoke testing.

## [2.0.10] - 2026-08-18

### Changed
- **Standardized Canonical Command Naming**: Standardized all Mainline Stages (`00-explore`, `10-define`, `20-spec`, `30-plan`, `40-execute`, `50-verify`, `60-report`, `70-deliver`) and Companion Commands to use a single Canonical Name, completely removing confusing shorthand and redundant semantic aliases from core documentation and tables.
- **AI Provider Invocation Guideline**: Added clear and concise instructions across `AGENTS.md`, `README.md`, and `README.th.md` explaining that command invocation syntax (Plain Name, `/`, or `$`) depends on the AI Provider or tool being used (e.g., Slash Commands for Claude Code & Antigravity, Dollar Macro for OpenAI Codex CLI).
- **Skill Adapters & Template Alignment**: Updated usage blocks and next-step references across all `SKILL.md` files in `.agents/skills/` and `.claude/skills/`, and synchronized template package.

## [2.0.9] - 2026-08-18

### Added
- **Companion Skills (`try`, `rollback`, `ci`, `brief`)**: Integrated 4 high-value companion skills from Blueprint (`/try` for human manual QA walkthroughs, `/rollback` for safe run reversal planning with dependency risk analysis, `/ci` for automated GitHub Actions pipeline setup, and `/brief` for read-only scope/risk pre-checks before spec).
- **Autonomous Bounded Loop (`autopilot`)**: Added `/autopilot` for continuous execution across Spec -> Plan -> Implement -> QA Verify -> Report Digest with checkpoint commits and strict hard stops (no auto-merge, push, or deploy).
- **Standardized `[Devflow]` Prefix**: Added `[Devflow]` prefix across all 104 skill descriptions in `.agents/skills/` and `.claude/skills/` for cleaner categorization and better AI agent discovery.
- **Reviewed & Enhanced Descriptions**: Significantly improved descriptions for all companion wrappers and specialist skills to provide concrete action, purpose, and trigger intents.

## [2.0.8] - 2026-08-18

### Added
- **Onboarding & Adoption Companion Skills (`onboard`, `adopt`)**: Introduced dedicated setup and ingestion workflows. `/onboard` detects stack, tunes `AGENTS.md` commands and `coding-standards.md`, and initializes baseline context for freshly scaffolded projects. `/adopt` provides a read-only survey and intent interview to bootstrap DevFlow context into existing brownfield codebases.
- **Health Check & Diagnostics Skill (`doctor`)**: Added a read-only diagnostic skill (`/doctor`) to verify context file completeness, adapter parity, command validity, active run progression, and detect workflow drift.
- **Router Integration**: Upgraded the flagship `devflow` router to automatically detect unconfigured projects and route users to `/onboard` or `/adopt`, and to recommend `/doctor` for diagnostics.
- **Ecosystem Synchronization**: Added `onboard`, `adopt`, `doctor` across [AGENTS.md](AGENTS.md), [CLAUDE.md](CLAUDE.md), package installer template, and documentation.

## [2.0.7] - 2026-08-18

### Added
- **Blueprint-Style Self-Contained Model**: Upgraded [AGENTS.md](file:///d:/Projects/devtools/nexus-devflow/AGENTS.md) to a comprehensive, self-contained operating blueprint with execution rules for OpenAI Codex, Google Antigravity, Claude Code, Cursor, and generic AI coding assistants.
- **Mandatory Tool Reading Directive**: Added explicit instructions in `AGENTS.md` for agents without background skill loaders (e.g. OpenAI Codex CLI, Aider) to inspect `.agents/skills/<skill>/SKILL.md` before executing stages.
- **Universal Command Invocations**: Native support for normal stage names (`00-explore`, `10-define`, `20-spec`, `devflow`), semantic aliases (`discover`, `spec`, `implement`, `verify`, `report`, `release`, `status`), Codex macro syntax (`$00-explore`), and slash commands (`/00-explore`).
- **State-Aware Inspection in `devflow` Router**: Upgraded flagship `devflow` guide to automatically scan active runs in `devflow/runs/` and `devflow/context/current-stage.md` to recommend the exact next step.

### Fixed
- **HTML Report Template Path**: Fixed template resolution in `scripts/lib/render-html/md2html-report.mjs` to dynamically look in `.agents/skills/md2html/template.html` and `.claude/`.

## [2.0.6] - 2026-08-17

### Removed
- **Obsolete Documentation Cleanup**: Removed 3 outdated documentation files (`docs/prompt-addons.md`, `docs/install-update-troubleshooting.md`, `docs/upgrade-path.md`) from `docs/`.

### Improved
- **Release Guidance**: Updated `docs/release-process.md` with DevFlow 2.0 standard validation commands and NPX installer update checks.

## [2.0.5] - 2026-08-17

### Removed
- **Legacy Index Artifact Removal**: Removed `devflow/context/project_index.json` and `scripts/generate-project-index.mjs` to eliminate machine-specific hardcoded local paths.

### Fixed
- **Portable Link Hygiene**: Replaced all hardcoded developer machine absolute paths (such as `D:/Projects/...` or `D:\devtools\...`) with clean, portable relative markdown links across `docs/` and framework skills.

## [2.0.4] - 2026-08-17

### Fixed
- **Pre-commit Git Hook Removal**: Removed `.git/hooks/pre-commit` and `scripts/install-git-hook.mjs` to prevent git commits from auto-generating `graphify-out/` artifacts.
- **NPM Scripts Hygiene**: Removed `graphify:hook:install` from `package.json`.

## [2.0.3] - 2026-08-17

### Removed
- **Obsolete Scripts Cleanup**: Removed 7 outdated scripts (`migrate-to-blueprint-adapters.js`, `update-skill-paths.mjs`, `ob-runner.mjs`, `ob-tools.mjs`, `install-codex-global.mjs`, `update-codex-global.mjs`, `test-install-codex-global.mjs`).
- **NPM Scripts Cleanup**: Removed legacy script commands (`ob-loop`, `codex:install-global`, `codex:check-global`, `codex:update-global`, `codex:update-global:pull`, `validate:all`) from `package.json`.

## [2.0.2] - 2026-08-17

### Removed
- **Obsolete Skills Removal**: Removed 16 outdated/obsolete skills (`check-for-updates`, `devflow-concept-intake`, `prompt-addons`, `prp-dev-fastapi`, `prp-dev-multiplatform`, `prp-dev-odoo`, `prp-dev-php`, `prp-sa-ba`, `obsidian-cli`, `obsidian-bases`, `obsidian-markdown`, `obsidian-clipper-template-creator`, `english-to-thai-translator`, `red-team-tactics`, `writing-great-skills`, `devflow-wiki`) from `.agents/skills` and `.claude/skills`.

### Improved
- **Package Size Optimization**: Reduced NPX installer package size from 688 kB to 621 kB and total overlay files from 426 to 362 clean files.
- **Skill Routing Accuracy**: Increased evaluation Rank 1 match accuracy to 98.96% across 96 active skills.

## [2.0.1] - 2026-08-17

### Changed
- **Workspace Layout Migration**: Completed migration of all remaining `.workspaces` path references in skills, docs, and scripts to `devflow/`.
- **NPM Package README**: Aligned package `README.md` for `@jakkrichm/create-nexus-devflow` with Blueprint standard design and badges.
- **Git Ignore**: Added `graphify-out/` to `.gitignore`.

## [2.0.0] - 2026-08-17

### Added
- **NPX Overlay Installer**: Package `packages/create-nexus-devflow` (`@jakkrichm/create-nexus-devflow`) allowing instant installation or update via `npx @jakkrichm/create-nexus-devflow`.
- **Multi-Tool Adapter Layer**: Dual adapter architecture supporting Codex & Google Antigravity ([.agents/skills/](file:///.agents/skills/)) and Claude Code ([.claude/skills/](file:///.claude/skills/)).
- **Universal Source of Truth**: Unified `AGENTS.md` entry point and lightweight `CLAUDE.md` (`@AGENTS.md`).
- **DevFlow Framework Context**: Added `devflow/context/` (`project-overview.md`, `coding-standards.md`, `ai-interaction.md`) and `devflow/reference/running-id-contract.md`.
- **Skill Routing Evaluation Suite**: Evaluation dataset in `evals/routing/` covering skills with 98.96% Rank 1 accuracy.
- **GitHub Workflows & Release Pipeline**: GitHub Actions workflows for automated verification (`validate.yml`) and automated npm publishing (`publish.yml`).

### Changed
- Migrated all legacy `.agent/workflows/` and `.agent/skills/` into standard `.agents/skills/<skill>/SKILL.md` format.
- Consolidated goal runner and maintenance scripts under `scripts/`.

### Removed
- Completely removed legacy `.agent/` folder in favor of clean `.agents/` and `.claude/` adapters.
