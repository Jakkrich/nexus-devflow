# AI_HANDOFF — `Jakkrich/nexus-devflow`

Project governance, live engineering handbook, and cross-provider agent handoff hub for **Nexus-DevFlow** (`main` & active development branches).
Released delivery history lives in [`devflow/history/HISTORY.md`](./devflow/history/HISTORY.md). Repository rules, active locks, architecture notes, known pitfalls, and recent cross-provider change logs live in §0–§6 below.

## 0. Start here

1. Read [`devflow/history/HISTORY.md`](./devflow/history/HISTORY.md) and `AI_HANDOFF.md` §1–§2 plus the top 3 entries of §6 before editing code.
2. Check §2 (`Active Lock`) so you do not overwrite files owned by another active provider/agent or branch.
3. Read §3–§5 only as needed for installer/template packaging, multi-run state isolation, validation budgets, and open tech debt.

## 1. Current State (update on every change)

| Field | Value |
|---|---|
| Repository / Owner | `Jakkrich/nexus-devflow` (active branch `main`) |
| Last known commit | `cb5c586` (`main`, merged `DEVFLOW-NPM-RENAMES-GITIGNORE` & cleaned up 27 linked worktrees) |
| Runtime / Stack | TypeScript + Node.js `>=18.17` + ESM CLI (`@jakkrichm/create-nexus-devflow`, `nexus-devflow`) + Markdown adapter skills |
| Build command | `npm run sync:adapters && npm --prefix packages/create-nexus-devflow run prepack` |
| Test / Verify command | `npm run check && npm run check:static && npm run check:budgets && npm run validate:docs && npm test && npm run verify:update-resilience && npm run test:browser && npm run check:release` |
| Deploy | npm publish (`packages/create-nexus-devflow`, `packages/nexus-devflow`) + GitHub Pages (`docs/`) |

### Repo Invariants & Wrap-up (never break)

- **Exactly 15 Core Skills:** `.agents/skills/` and `.claude/skills/` must stay byte-identical for all 15 Core Skills via `npm run sync:adapters`.
- **Budget ceilings:** Keep `AGENTS.md` `<= 8,000` bytes and stay within per-skill byte budgets (`npm run check:budgets`).
- **Sanitized template parity:** `packages/create-nexus-devflow/scripts/prepare-template.ts` must ship clean starter files (`AGENTS.md`, `AI_HANDOFF.md`, `devflow/project-plan.md`, `devflow/build-plan.md`, `devflow/history/HISTORY.md`) with zero repo-specific history leaked.
- **Never delete user `AI_HANDOFF.md`:** Installer `update` and `uninstall` must preserve an existing project `AI_HANDOFF.md` under all circumstances.
- **On finish:** Update or clear your row in §2 (`Active Lock`), prepend an entry at the top of §6 (keep latest ~10 entries), update `## 1. Current State`, and report changed files + exact test output.

---

## 2. Active Lock (lightweight conflict guard)

| Provider / Agent | Branch / Worktree | Since | Task | Files touched |
|---|---|---|---|---|
| — | — | — | no active tasks | — |

---

## 3. Architecture & Entry Points

- **CLI & Engines:** `packages/create-nexus-devflow/bin/create-nexus-devflow.ts` dispatches to `lib/{update,uninstall,doctor,status,project-status-engine,active-context-engine,branch-context,gatekeeper-engine,check-pipeline,completion-archive,review,findings,overview-integrity,skill-manager}.ts`.
- **Adapters & Templates:** `.agents/skills/` is the canonical skill source; `scripts/sync-adapters.js` mirrors to `.claude/skills/`. `packages/create-nexus-devflow/scripts/prepare-template.ts` builds the npm overlay template in `packages/create-nexus-devflow/template/`.
- **Validation & Release Gate:** `scripts/check-devflow.ts`, `scripts/validate-framework.ts`, `scripts/check-skill-budgets.mjs`, `scripts/check-release-readiness.ts`, and `scripts/test/*.test.ts`.

---

## 4. Known Pitfalls

- **`loadTrackedRepoIndex` in `prepare-template.ts`:** `git ls-files -z` skips untracked files when copying template assets; stage new template files (`git add -N`) before running `prepack` / `check:release`.
- **Windows PowerShell & UTF-8 BOM:** External tools or PowerShell 5.1 may write UTF-8 BOM (`\uFEFF`); parsers in `project-config.ts`, `current-work.ts`, `findings.ts`, `review.ts`, and `branch-context.ts` must strip leading BOM.
- **2s Git Cache (`git-status.ts`):** `DEFAULT_GIT_CACHE_TTL_MS = 2000` caches `git.available` per path; tests running `git init` after reading status in the same folder should isolate directories or clear cache.
- **`skill-hygiene.test.ts` guards:** `overview/SKILL.md` must guard `npm run overview` behind `package.json`, and bundled extra instructions must use `npx nexus-devflow skill add <name>`.

---

## 5. Tech Debt / Open Gaps

- [ ] Wave 2 (`run init` ID/attempt allocation & `review prepare/verify` CLI) pending discovery/intake when prioritized.

---

## 6. Recent Handoffs / Change Log (newest at top)

### 2026-12-13 · Antigravity · Worktree Cleanup & `DEVFLOW-NPM-RENAMES-GITIGNORE` Merge (`main`, `cb5c586`)
- **What:** Audited all 28 linked worktrees and leftover folders in `D:/devtools/nexus-devflow-wt/`. Safely unlinked `node_modules` NTFS junctions and removed 22 already-merged worktrees (21 strict `main` ancestors + `DEVFLOW-STATUS-ONBOARD-STALE` equivalent to `787fd27`), 5 superseded/scratch worktrees (`DEVFLOW-CONFIG-DOCS-MISMATCH`, `DEVFLOW-CONTRIB-PREPARE-TEMPLATE-NOTE`, `DEVFLOW-EVIDENCE-ARTIFACT-ABSPATH`, `DEVFLOW-FIX-B-EVIDENCE-PACKET`, and `feat/grok-build-adapter`), and 3 empty/junction-only leftover dirs (`INTEGRATION-CHECK`, `ORDER-CHECK`, `VERIFY-COVERAGE`), leaving unrelated `E:/Godot/duelyst` worktrees (`STEP7-*`) untouched. Fixed `packages/create-nexus-devflow/test/reports-install-npmignore.test.ts` (object parameter signature for `prepareUpdate` + self-contained npm-style fixture independent of transient `template/`), skipped `devflow/reports/.npmignore` in `collectSourceFiles` (`packages/create-nexus-devflow/lib/update.ts`) so npm's rename artefact never overwrites a user-authored `.npmignore` or enters `managedFiles`, committed `1600a76`, merged `--no-ff` into `main` (`cb5c586`), and removed `DEVFLOW-NPM-RENAMES-GITIGNORE`.
- **Why:** Reconcile lingering worktrees into `main` without losing unfinished npm `.npmignore` restoration work or touching `main/node_modules` via junctions.
- **Verification:** `npm run check`, `npm run check:static`, `npm test` (`297/297` package + `6/6` overview + `12/12` sandbox + `7/7` run-state + `81/81` tooling), and `npm run verify:update-resilience` passed in worktree before merge; re-verifying on `main`.
- **Pending / Notes for next agent:** `git worktree list` now has only `main` (`D:/devtools/nexus-devflow`); no active lock.

### 2026-12-07 · ENGINEERING · Single Evidence Packet per commit shared by `/check` and `/complete` (`main`, uncommitted)
- **What:** Added `packages/create-nexus-devflow/lib/commit-evidence.ts` (read/record/reuse of one `devflow/reports/{run-id}/evidence.json` keyed by `commit`, with `criteria`, exact `command`, `outcome`, and existing `artifactPaths`) plus a real CLI surface `npx nexus-devflow evidence record|reuse` (`--command`, `--outcome`, `--criteria`, `--artifact`, `--run-id`, `--json`; `reuse` exits 0 only when the passing result may be reused, 1 otherwise) wired in `packages/create-nexus-devflow/bin/create-nexus-devflow.ts` (command union, parser, help). `.agents/skills/{check/reference/verify.md,complete/SKILL.md}` + `.claude` mirrors now name that command instead of prose-only advice; `scripts/data/cli-pages.ts` (+ regenerated `docs/`) documents it. Tests: restored the three `inspectRunEvidence`/`inspectVerifyDriverSkill` tests that were removed by the previous task, added 7 packet/reuse tests in `test/evidence-packet.test.ts`, a `parseArgs` dispatch test in `test/check-pipeline.test.ts`, and `/check`–`/complete` wiring guards in `scripts/test/skill-hygiene.test.ts`.
- **Why:** `/check` and `/complete` had no shared artifact to reuse, so a clean commit re-ran the same gate and copied a second report; agents could also claim readiness off a stale or metadata-free report.
- **Verification:** `npm run check`, `npm run check:static`, `npm run check:budgets`, `npm run validate:docs`, `npm test` (77/77), `npm --prefix packages/create-nexus-devflow test` (229/229), `npm run test:package` — all pass on `b7c7af6` + working tree. Behaviour proven out-of-repo (`D:\devtools\devflow-probe\single-evidence-proof.mjs`) against the built CLI: 15/15 invariants (no-packet, one-file packet, same-commit reuse, command mismatch, uncovered criteria, commit change, artifact missing, dirty tree, record-does-not-self-invalidate, failed check, legacy `evidence.md` readable-but-not-reusable, unsafe run ID, reviewer gate untouched).
- **Pending / Notes for next agent:** Not committed/merged/pushed (authorization covered edits + out-of-repo proof only). Real Codex/Claude `/check`→`/complete` sessions were **not** run: Codex is at its usage limit and the Claude CLI proxy (`localhost:8082`) is down, so the behaviour was proven through the CLI that both adapters call. `devflow/reports/` is an active run directory in some repos, so the "clean commit" check deliberately ignores edits under it.

### 2026-12-07 · ENGINEERING · Split `--all` (queue select) from `--merge` (local merge permission) (`main`, uncommitted)
- **What:** `--all` now only selects the queue and stops at verified Evidence Packets; local squash-merge requires an explicit `--merge`. Updated `.agents/skills/devflow-mode/{SKILL.md,playbooks/autonomous-queue.md,playbooks/feature.md}`, mirrored `.claude/skills/*`, `devflow/context/ai-interaction.md`, `scripts/data/{commands,workflow}-pages.ts` (+ regenerated `docs/`), and the `--all`-vs-`--merge` guards in `scripts/test/skill-hygiene.test.ts`.
  **Scope note (worktree split):** this branch (`feat/devflow-all-merge-split`) does **not** contain the Evidence Packet machinery (`packages/create-nexus-devflow/lib/evidence-packet.ts`, `.agents/skills/{check,complete}/*`) — that belongs to `feat/devflow-single-evidence`. The two only touch disjoint hunks, but **`feat/devflow-single-evidence` must merge first**; this branch's playbook text references "verified Evidence Packets" and is only fully realised after that merge. Shared-file ownership: `scripts/test/skill-hygiene.test.ts` — this branch owns the `--all`/`--merge`/`autonomous-queue` asserts, `feat/devflow-single-evidence` owns the `evidence.json`/`/check`+`/complete` asserts; `AI_HANDOFF.md` — each branch carries only its own §6 entry.
- **Why:** The old playbook treated `--all` as merge authority, so a queue run silently squash-merged verified features and deleted their branches while the user still believed they were reviewing.
- **Verification:** `npm run check`, `npm run check:static`, `npm run check:budgets`, `npm run validate:docs`, `npm test` (77/77), `npm run test:package`, `npm run check:release` — all pass on `b7c7af6` + working tree. Behaviour proven in an out-of-repo probe (`D:\devtools\devflow-probe`): 11/11 invariants for `--all` vs `--all --merge`, plus 4/4 dependency-scope invariants.
- **Pending / Notes for next agent:** Not committed/merged/pushed (this authorization covered only the file edits + out-of-repo proof). Real Codex/Claude runs of the queue were **not** possible: Codex hit its usage limit and the Claude CLI proxy (`localhost:8082`) is down, so behaviour was replayed deterministically against the playbook steps instead.


### 2026-12-07 · ENGINEERING · Migration docs: standalone v3 without `pstack` / no `execution.engine` (docs only) (`main`, uncommitted)
- **What:** `README.md:205` + `README.th.md:205` no longer claim `update` writes `execution.engine: "auto"`; both now say supported defaults are applied when the config is **read** (not written), that `/devflow-mode` / `$devflow-mode` runs with no `pstack`, to remove only the stale `execution.engine` key (no replacement key) and verify with `npx nexus-devflow doctor`, and that a customized `devflow/config.json` surfaces as a conflict which `update` does **not** merge for you (preview with `--dry-run`). `scripts/data/start-pages.ts` (Updating DevFlow) carries the same three migration steps plus a new `devflow/config.json` warning in the Conflicts section, and `docs/` was regenerated (`npm run build:docs`). `devflow/decisions/ADR-001-devflow-v3-pstack-architecture.md` keeps its original decision text and now marks `pstack`/`execution.engine` as removed, citing `CHANGELOG.md:69` and the §6 "Remove starter-kit/engine coupling" entry (the old `AI_HANDOFF.md:121` line pointer had drifted, so it is referenced by heading instead). No config schema, key, auto-converter, or `pstack` dependency was added.
- **Why:** The migration notes told users `update` auto-fills `execution.engine`, which cannot happen — the key is now an unknown key that makes `devflow/config.json` invalid until it is removed.
- **Verification:** `npm run check` (`229/229` package tests), `npm run check:static`, `npm run validate:docs` (`PASS 100%`), `npm test` (`77/77`). Out-of-repo proof `D:\devtools\devflow-probe\migration-no-engine-proof.mjs` against the built CLI: 19/19 invariants — fresh install with no `pstack` (both adapters + bundled playbooks + no `engine` key written + `doctor` valid), legacy config with `execution.engine` + custom values (`doctor` warns until only `engine` is removed, then passes, `stepReview=every`/`tier=standard`/`check=always` preserved through read-time resolution, `--dry-run` leaves the file byte-identical), `--cursor` → `grok` on `.agents/skills/`, and the docs checks.
- **Pending / Notes for next agent:** Not committed/merged/pushed (docs-only authorization). ADR-001 lives under gitignored `devflow/decisions/`, so it is a local record and does not appear in `git status`; the tracked documentation surface is the two READMEs plus `scripts/data/start-pages.ts` and regenerated `docs/`. Real Codex/Claude `/devflow-mode` sessions were not run (Codex at usage limit, Claude CLI proxy down); `/devflow-mode` availability was proven by skill/playbook presence plus the CLI that installs them.

### 2026-12-07 · ENGINEERING · Shared next-action routing for `/devflow-help` ⇄ `/devflow-mode` (`feat/help-mode-shared-routing`, uncommitted worktree)
- **What:** Added `.agents/skills/devflow-mode/reference/routing.md` as the single rule set (preconditions → active-run table → idle table → Spec Workbench signals → stop rows). `devflow-help/SKILL.md` and `devflow-mode/SKILL.md` + `playbooks/feature.md` now point at that file instead of restating rules; `devflow-mode` gained a Non-Negotiable "One Routing Rule Set". `lib/project-status-engine.ts` now applies two preconditions the reference already documented: an invalid `devflow/config.json` routes to `/devflow-help doctor`, and an idle workspace with a missing/stale/oversized overview routes to `/overview` (a missing overview only when the planning docs exist, so `/overview` can actually succeed). Tests: new `test/routing-shared-source.test.ts` (rule-singularity + 8 states through the real engine), and `scripts/test/skill-hygiene.test.ts` now asserts the Spec Workbench signals live in the reference rather than in `devflow-help`.
- **Why:** `/devflow-help` (6-row ladder), `/devflow-mode` (Step 1/2), and `playbooks/feature.md` each decided the next step separately, so the two commands could name different next actions for the same workspace.
- **Verification:** `npm run check` (232/232 package tests), `npm test` (77/77), `npm run check:static`, `npm run check:budgets`. Adapter-parity proof `D:\devtools\devflow-probe\help-mode-routing-parity.mjs`: 30/30 invariants — both adapter trees resolve the same routing bytes, and all 8 states produce one command in the engine and in the table for both `.agents` and `.claude`.
- **Pending / Notes for next agent:** Uncommitted by design (kept in worktree `D:\devtools\nexus-devflow-help-routing` for review; no push/merge). Real Codex and Claude sessions were **not** run: Codex is over its usage limit and the Claude CLI proxy (`localhost:8082`) refuses connections while direct API is unreachable, so parity was proven structurally (identical rules per adapter + engine agreement) instead of by model output. `node_modules` in the worktree is a junction to the main repo so gates could run without a second install.

### 2026-12-01 · Antigravity · First-Class Grok Build (`grok`) Adapter & `cursor` Alias (`main`)
- **What:** Added [packages/create-nexus-devflow/lib/adapters.ts](packages/create-nexus-devflow/lib/adapters.ts) as the single adapter registry (`VALID_ADAPTERS`, `ADAPTER_ALIASES`, `ADAPTER_CLI_CHOICES`, `ADAPTER_SKILLS_PATHS`, `MANAGED_ADAPTER_ROOTS`, `normalizeLogicalAdapter`, `resolveAdapterList`) supporting `grok` with `cursor` normalized as an alias to `grok` over `.agents/skills/` + `AGENTS.md`; wired `update.ts`, `project-metadata.ts`, `review.ts`, `doctor.ts`, `bin/create-nexus-devflow.ts` (`--grok`, `--cursor`, `--adapter grok|cursor`), `scripts/scaffold-sandbox.ts`, and `scripts/e2e/harness.ts` (`AGENT_ADAPTERS.grok`); added/updated unit tests in `adapters.test.ts`, `update.test.ts`, `project-metadata.test.ts`, `review.test.ts`, `scaffold-sandbox.test.ts`, and `e2e-harness.test.ts`; updated `AGENTS.md`, `devflow/workflow.md`, skill references (`audit`, `devflow-help`), READMEs, `scripts/data/*`, and regenerated `docs/` (`sync:adapters` + `build:docs`).
- **Why:** Cursor rebranded to Grok Build while keeping `.agents/skills/` and `AGENTS.md` compatibility; centralizing adapter definitions removes duplicated lists and keeps the 2-tree (`.agents` ↔ `.claude`) invariant intact.
- **Verification:** `npm run check`, `npm run check:static`, `npm run check:budgets`, `npm run validate:docs`, `npm test`, `npm run test:package`, and `npm run check:release` after final edit.
- **Pending / Notes for next agent:** Uncommitted working tree on `main` ready for review/commit; no active lock.

### 2026-12-01 · Antigravity · Fix Windows Node 20 `prepare-template.ts` `fs.cp` Filter & `tsx --test` Glob (`main`)
- **What:** Added [scripts/run-tsx-tests.mjs](scripts/run-tsx-tests.mjs) to expand directory targets into explicit sorted `*.test.*` file paths before invoking `tsx/cli --test` and updated `packages/create-nexus-devflow/package.json` (`test`) + `package.json` (`test:tooling`) with unit tests in [scripts/test/run-tsx-tests.test.ts](scripts/test/run-tsx-tests.test.ts); replaced `fs.cp(..., { filter })` + `path.relative(repoRoot, src)` in [packages/create-nexus-devflow/scripts/prepare-template.ts](packages/create-nexus-devflow/scripts/prepare-template.ts) with `copyFilteredTree` tracking explicit normalized relative paths directly, plus regression test in [packages/create-nexus-devflow/test/prepare-template.test.ts](packages/create-nexus-devflow/test/prepare-template.test.ts).
- **Why:** On `windows-latest / Node 20`, (1) `cmd.exe` does not expand globs and Node 20 `node --test` rejects `test/*.test.ts`, and (2) Node 20 `fs.cp` passes `\\?\` namespaced paths to `filter(src)` causing `path.relative(repoRoot, src)` to miss all tracked template/extras entries (`Applied: 8 file(s)`).
- **Verification:** `npm run check`, `npm test`, `npm --prefix packages/create-nexus-devflow run check:pack`, and `npm run check:release` after final edit.
- **Pending / Notes for next agent:** Ready for commit & push on `main`; no active lock.

### 2026-11-30 · Antigravity · Getting Started & File Reference Docs Refinement (`main`)
- **What:** Updated [scripts/data/start-pages.ts](scripts/data/start-pages.ts), [scripts/data/reference-pages.ts](scripts/data/reference-pages.ts), [docs/index.html](docs/index.html), and [e2e/docs-site.spec.ts](e2e/docs-site.spec.ts) to remove the "Scaffold the application" step so setup starts directly at `npx nexus-devflow`, added the full Post-Install Folder Structure (`AGENTS.md`, `CLAUDE.md`, `AI_HANDOFF.md`, `.agents/skills/`, `.claude/skills/`, `.nexus/nexus-devflow.json`, `devflow/`) to `getting-started` and `file-reference`, and added a dedicated `AI_HANDOFF.md` (§0–§6 + Update/Uninstall Immunity) guide section; rebuilt all 42 pages via `npm run build:docs`.
- **Why:** Make post-install layout and `AI_HANDOFF.md` purpose clear on the documentation site without unnecessary app scaffolding prerequisites.
- **Verification:** `npm run build:docs`, `npm run validate:docs`, `npm run check:static`, `npm run test:browser`, and `npm run check:release` after final edit.
- **Pending / Notes for next agent:** Ready for review/commit on `main`; no active lock.

### 2026-11-30 · Antigravity · Ultra-Clean Purge (Keep `browseros-neo`, Remove Visual/Vendor/Git Installer) (`main`)
- **What:** Purged Visual Companions (`archify`, `diagram-design` + `evals/routing/`), 7 extras (`ci`, `convert-any-to-md`, `release`, `rollback`, `setup-tests`, `vendor`, `verify-harness`), `devflow/.vendor/` + `.gitignore` entry, and all third-party Git skill installer / `vendor` immunity machinery (`DefaultGitRepositoryAdapter`, `SkillRepositoryAdapter`, `KNOWN_SKILL_ALIASES`, `isAntivirusSafeVendorPath`, `findSkillSourceDirectory`, `discoverSkillsInDirectory`, `DEVFLOW_PROTECTED_SKILLS`, `thirdPartySkills`, `customVendorSkills`, `skill update/restore`, `--name`, `--all`) from `packages/create-nexus-devflow/{bin,lib,scripts,test}`, keeping `browseros-neo` as the sole bundled opt-in extra; updated core skills, `devflow/workflow.md`, `devflow/context/{ai-interaction,coding-standards}.md`, READMEs, `scripts/data/*`, `docs/` (`42` subpages), and `e2e/docs-site.spec.ts`; added `validateUltraCleanPurge` in `scripts/validate-framework.ts` + seeded test `scripts/test/ultra-clean-purge.test.ts` and updated `scripts/check-docs-completeness.ts` (`100%` completeness + stale/orphan checks).
- **Why:** Simplify Nexus-DevFlow to 15 Core Skills + 1 opt-in extension (`browseros-neo`) with automated static and docs gates preventing regression.
- **Verification:** Re-running full suite (`sync:adapters`, `check`, `check:static`, `check:budgets`, `validate:docs`, `test`, `verify:update-resilience`, `test:browser`, `check:release`) after final edit.
- **Pending / Notes for next agent:** Ready for review/commit on `main`; no active lock.

### 2026-11-30 · Antigravity · Web Docs v3.1.0 Sync, Completeness Automation & Web QoL (`main`)
- **What:** Updated web docs (`scripts/build-docs-site.ts`, `scripts/generate-all-docs.ts`, `scripts/data/{commands,cli,start,reference,workflow,ship}-pages.ts`, `docs/index.html`, `docs/updates/index.html`) to v3.1.0 (added `commands/idea`, `commands/verify-harness`, `cli/commands`, `cli/mcp`, updated `overview stamp/check`, `complete prepare/archive`, `verify-layers`, `AI_HANDOFF.md`, `release:tag`, fixed `$continuous` -> `$devflow-mode --all`, regenerated 52 pages + `docs-search.json` + offline `docs/js/search-index.js`); added `scripts/check-docs-completeness.ts` (`npm run check:docs`, wired into `npm run validate:docs`) + seeded-mismatch tests in `scripts/test/docs-completeness.test.ts`; added web QoL in `docs/js/main.js` & `docs/css/style.css` (code-block copy buttons, offline `file://` search fallback & `ArrowUp`/`ArrowDown`/`Enter`/`/` keyboard nav, sidebar filter & active auto-scroll, heading `#` anchors, reading progress bar, back-to-top button); updated `e2e/docs-site.spec.ts`.
- **Why:** Ensure 100% of Core Skills (15/15), Extras & Aliases (11/11), Repo-local skills (5/5), CLI commands/subcommands (29/29), and MCP tools/resources (11/11) have up-to-date web manuals verified automatically, with zero broken links or stale command references.
- **Verification:** `npm run build:docs` (`52` pages), `npm run validate:docs` (`1018` contract files + `100%` completeness), `npm run test:browser` (`3/3` Playwright), `npm run check`, `npm run check:budgets`, `npm test` (`241+6+11+7+75`), and `npm run check:release` all passed.
- **Pending / Notes for next agent:** Ready for review/commit on `main`; no active lock.

### 2026-11-30 · Antigravity · Feature 133c `scripts/tag-release.ts` pre-flight guards (`feature/133c-tag-release-preflight-guards`)
- **What:** Added `runReleasePreflight`, `parseReleaseCliArgs`, strict semver validation (`calculateNextVersion`), and pre-commit/tag full verification (`npm run check`, `npm test`, `evaluateReleaseReadiness`) in `scripts/tag-release.ts`; shared `extractChangelogVersionSection` + UTF-8 BOM stripping from `scripts/check-release-readiness.ts`; added 15 tests in `scripts/test/tag-release.test.ts`; updated `.agents/skills/publish-devflow/SKILL.md` (synced to `.claude/skills/`); archived `133c-tag-release-preflight-guards.md`, checked `[x] 133c` & `[x] 133` in `devflow/build-plan.md`, and refreshed `devflow/context/project-overview.md`.
- **Why:** Enforce all `publish-devflow` pre-flight rules deterministically in code before mutating any release manifest or creating tags (completing Feature 133 Wave 1).
- **Verification:** Independent Reviewer (`2a2ab926-6730-4887-adf8-c23e05b6d3d0`) passed (`0 P0, 0 P1`); post-repair `check`, `check:static`, `check:budgets`, `npm test` (`241+6+11+7+73`), `check:release`, and `complete archive 133c-tag-release-preflight-guards --json` all passed (`0` failures).
- **Pending / Notes for next agent:** Committed on `feature/133c-tag-release-preflight-guards`; awaiting Option A delivery gate choice (local squash-merge to `main` or PR/MR). Wave 1 (`133a`–`133c`) is complete.

### 2026-11-30 · Antigravity · Feature 133b `complete prepare` / `archive` CLI (`feature/133b-complete-prepare-archive-cli`)
- **What:** Created `packages/create-nexus-devflow/lib/completion-archive.ts` (`prepareCompletionArchive`, `buildCompletionArchiveBuffer`, `executeCompletionArchive`), wired `complete prepare` & `complete archive` in `packages/create-nexus-devflow/bin/create-nexus-devflow.ts`, updated `.agents/skills/complete/reference/completion-archive.md` & `.agents/skills/complete/SKILL.md` (synced to `.claude/skills/`), added real-git tests in `packages/create-nexus-devflow/test/completion-archive.test.ts`, archived `133b-complete-prepare-archive-cli.md`, checked `[x] 133b` in `devflow/build-plan.md`, and refreshed `devflow/context/project-overview.md`.
- **Why:** Replace inline `node -e` and manual `sourceTree`/`absentOptional`/`specBytes`/`specSha256`/annotation assembly with deterministic, unit-tested CLI helpers.
- **Verification:** `sync:adapters`, `check` (`129/129` routing, `17/17` regression, `test:package`), `check:static`, `check:budgets`, `npm test` (`241+6+11+7+58`), `check:release`, and live `complete archive 133b-complete-prepare-archive-cli --json` all passed (`0` failures).
- **Pending / Notes for next agent:** Committed on `feature/133b-complete-prepare-archive-cli`; awaiting Option A delivery gate choice (local squash-merge to `main` or PR/MR). `133c` remains unchecked in `devflow/build-plan.md`.

### 2026-11-30 · Antigravity · Feature 133a `overview stamp` & `overview check` CLI (`feature/133a-overview-stamp-check-cli`)
- **What:** Added `stampOverviewContent`, `runOverviewStamp`, and `runOverviewCheck` in `packages/create-nexus-devflow/lib/overview-integrity.ts`; wired `overview stamp` (`--dry-run`, `--json`) and `overview check` (`--json`) in `packages/create-nexus-devflow/bin/create-nexus-devflow.ts`; updated `.agents/skills/overview/SKILL.md` + synced `.claude/skills/overview/SKILL.md`; added unit/CLI tests in `packages/create-nexus-devflow/test/overview-integrity.test.ts`; added Feature `133` (`133a`–`133c`) to `devflow/build-plan.md`, archived `133a-overview-stamp-check-cli.md`, and refreshed `devflow/context/project-overview.md`.
- **Why:** Replace manual LLM `devflow:source-hash` calculation and `< 20,000` byte checking in user projects with deterministic CLI enforcement while preserving exact byte parity.
- **Verification:** `sync:adapters`, `check` (`129/129` routing, `17/17` regression, `test:package`), `check:static`, `check:budgets`, `npm test` (`237+6+11+7+58`), `check:release`, and live `dist/bin/create-nexus-devflow.js overview check --json` all passed (`0` failures).
- **Pending / Notes for next agent:** Committed on `feature/133a-overview-stamp-check-cli`; awaiting Option A delivery gate choice (local squash-merge to `main` or PR/MR). `133b` and `133c` remain unchecked in `devflow/build-plan.md`.

### 2026-11-27 · Antigravity (Poteto) · Cross-provider AI_HANDOFF hub & v3.0.1 release preparation (`8d20a47`)
- **What:** Committed cross-provider `AI_HANDOFF.md` hub across `AGENTS.md`, `CLAUDE.md`, lifecycle skills, `prepare-template.ts`, `update.ts` (`USER_PRESERVED_SEED_FILES`), `doctor.ts` (`ai_handoff_hub`), `smoke-package.ts`, `check-release-readiness.ts`, and unit tests (`8d20a47`). Bumped all 4 lockstep manifests and MCP fallback version to `3.0.1` (skipping `3.0.0` to avoid npm collision) and added `[3.0.1]` notes in `CHANGELOG.md`.
- **Why:** Prepare clean `v3.0.1` Release State on `feat/devflow-v3-pstack-rework` pending explicit maintainer approval for `main` merge, `v3.0.1` tag, and push.
- **Verification:** Prior full suite + release gate (`check`, `check:static`, `check:budgets`, `test:routing` `129/129`, `npm test` `234+6+11+7+58`, `test:package`, `check:release`) passed; live CLI E2E (`/onboard` -> `/implement` -> `/complete` -> cold-start read) passed `13/13`; re-running full suite on `3.0.1` release prep.
- **Pending / Notes for next agent:** Awaiting maintainer approval to merge `feat/devflow-v3-pstack-rework` into `main`, create annotated tag `v3.0.1`, and `git push origin main --tags`.

### 2026-11-27 · Antigravity (Poteto) · Remove starter-kit/engine coupling and resolve QA Round 1–3 bugs (`1b33289`)
- **What:** Removed `pstack`/`chief-of-staff`/`execution.engine` coupling; fixed Multi-Run `runId`/`activeRuns` task/status resolution, `when-sensitive` completion gating, `malformed` spec gating (`--strict` & default), `review.ts` state/reports exclusions, UTF-8 BOM stripping, automatic `devflow/{.state,reports}/.gitignore`, JS `node --check` fallback, `run-state.mjs` label inheritance, and onboarding marker/template parity across skills and tests.
- **Why:** Complete v3.0.0 standalone architecture and bring all 3 isolated QA sandboxes to 9.0–9.2/10 readiness.
- **Verification:** `sync:adapters`, `prepack`, `check`, `check:static`, `check:budgets`, `test:routing`, `npm test` (231+ installer, 58 tooling), and `check:release` all exited `0`.
- **Pending / Notes for next agent:** Add cross-provider `AI_HANDOFF.md` hub feature into template, lifecycle docs, `update`/`uninstall`/`doctor`, and tests.
