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
| Repository / Owner | `Jakkrich/nexus-devflow` (active branch `feat/devflow-v3-pstack-rework`) |
| Last known commit | `8d20a47` (AI_HANDOFF cross-provider hub feature; v3.0.1 release metadata prepared next) |
| Runtime / Stack | TypeScript + Node.js `>=18.17` + ESM CLI (`@jakkrichm/create-nexus-devflow`, `nexus-devflow`) + Markdown adapter skills |
| Build command | `npm run sync:adapters && npm --prefix packages/create-nexus-devflow run prepack` |
| Test / Verify command | `npm run check && npm run check:static && npm run check:budgets && npm run test:routing && npm test && npm run check:release` |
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

- **CLI & Engines:** `packages/create-nexus-devflow/bin/create-nexus-devflow.ts` dispatches to `lib/{update,uninstall,doctor,status,project-status-engine,active-context-engine,branch-context,gatekeeper-engine,check-pipeline,review,findings,overview-integrity,skill-manager}.ts`.
- **Adapters & Templates:** `.agents/skills/` is the canonical skill source; `scripts/sync-adapters.js` mirrors to `.claude/skills/`. `packages/create-nexus-devflow/scripts/prepare-template.ts` builds the npm overlay template in `packages/create-nexus-devflow/template/`.
- **Validation & Release Gate:** `scripts/check-devflow.ts`, `scripts/validate-framework.ts`, `scripts/check-skill-budgets.mjs`, `scripts/check-release-readiness.ts`, and `scripts/test/*.test.ts`.

---

## 4. Known Pitfalls

- **`loadTrackedRepoIndex` in `prepare-template.ts`:** `git ls-files -z` skips untracked files when copying template assets; stage new template files (`git add -N`) before running `prepack` / `check:release`.
- **Windows PowerShell & UTF-8 BOM:** External tools or PowerShell 5.1 may write UTF-8 BOM (`\uFEFF`); parsers in `project-config.ts`, `current-work.ts`, `findings.ts`, `review.ts`, and `branch-context.ts` must strip leading BOM.
- **2s Git Cache (`git-status.ts`):** `DEFAULT_GIT_CACHE_TTL_MS = 2000` caches `git.available` per path; tests running `git init` after reading status in the same folder should isolate directories or clear cache.
- **`skill-hygiene.test.ts` guards:** `overview/SKILL.md` must guard `npm run overview` behind `package.json`, and `skill add|update` instructions must use `npx nexus-devflow skill add|update`.

---

## 5. Tech Debt / Open Gaps

- [ ] Merge `feat/devflow-v3-pstack-rework` to `main`, tag `v3.0.1`, and push `origin main --tags` to publish `@jakkrichm/create-nexus-devflow@3.0.1` and `nexus-devflow@3.0.1` (skipping `3.0.0` because `@jakkrichm/create-nexus-devflow@3.0.0` already exists on npm).

---

## 6. Recent Handoffs / Change Log (newest at top)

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
