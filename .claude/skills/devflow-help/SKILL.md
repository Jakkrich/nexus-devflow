---
name: devflow-help
description: "[devflow] State-aware interactive guide, ready-to-send prompt builder, unified status (--exec), doctor health check, and legacy command router for DevFlow workflows. Use for /devflow-help, /devflow, /devflow doctor, or /devflow --exec."
argument-hint: "[status | doctor | --exec | \"<question or request>\"]"
---

# devflow-help - Interactive Guide, Status & Doctor (Read-Only)

**Context reuse:** Reuse any required file already loaded in project instructions or the current session. Read it again only if absent, changed, or exact current bytes or line references are needed.

`devflow-help` replaces the legacy `/devflow` skill. It is strictly **read-only** (its only repair is an approved `reset` of malformed generated `devflow/.state/run.json` in `doctor` mode) and never starts mutating work or spends subagent tokens when the user only asked for guidance. Give the user an accurate diagnosis and one ready-to-send prompt when appropriate.

---

## Mode Selection

- **Question / "how do I..." / skill-picking request (`/devflow-help "<question>"`)**: Follow **Interactive Guide & Prompt Builder** below.
- **No argument or `status` (`/devflow-help`, `/devflow-help status`, `/devflow`, `/devflow --exec`)**: Follow **Status Mode** below.
- **`doctor` (`/devflow-help doctor`, `/devflow doctor`)**: Read and execute `reference/doctor.md` for full DevFlow setup, adapter, verify driver, `devflow-help/scripts/run-state.mjs`, `AGENTS.md`, config, and `project-overview.md` diagnostics. At or above 20,000 bytes, call it oversized. If `devflow/.state/run.json` is malformed, ask `Reset the malformed run state now?` before running `reset`.

---

## Interactive Guide & Prompt Builder (State-Aware)

Inspect current workspace state silently before answering:
1. Check `AGENTS.md` for `<!-- devflow:onboarding-required -->` (not onboarded -> recommend `/onboard` first).
2. Check `devflow/config.json` (`execution.tier`, `execution.autoApproveSpec`, `execution.autoCommitFeatureBranch`, `delivery.gate`).
3. Check whether a project-local `.agents/skills/verify/SKILL.md` driver exists (if absent, note that real-app proof is limited until `/onboard` sets one up).
4. Check `devflow/context/{xxx-slug}/` and `devflow/build-plan.md` for active specs, open P0/P1 blockers, or the next unchecked feature.

Answer concisely by category (**Get set up**, **Start a task with `/devflow-mode`**, **Pick a skill or playbook**, **Fix a stuck run**, or **Customize playbooks via `devflow/playbooks/` or `.agents/playbooks/`**), link the relevant `SKILL.md` or playbook, and hand the user **one concrete copy-paste prompt** tailored to their current workspace state.

### Routing by Task Nature (`devflow-mode` vs `feature`)
Both commands pick the next step from `../devflow-mode/reference/routing.md` (idle rows + the Spec Workbench signals in its §4). Do not restate those rules here: read the file, apply its idle row, and speak the result in your own words with a one-line reason.

Guidance for this skill only — never output an ambiguous `"/devflow-mode or /feature"` pair: choose the row's command and name the single signal that chose it.

---

## Status Mode (`status` / `--exec`)

Gather without dumping full files:
1. **Onboarding & Config**: Read `devflow/config.json` (report `qualityGates.regular`, `qualityGates.continuous`, `review.independentExecution`, `execution` [`tier`, `autoApproveSpec`, `autoCommitFeatureBranch`], and `delivery.gate`; if invalid, `Repair order:` -> `/devflow-help doctor` instead of guessing). If `AGENTS.md` still contains `<!-- devflow:onboarding-required -->`, recommend `/onboard`. Check `AI_HANDOFF.md` `§2 Active Lock` when present for concurrent provider activity.
2. **Build Plan & Overview**: Summarize checked vs. total items in `devflow/build-plan.md` and next unchecked leaf. Check `devflow/context/project-overview.md` freshness via `/overview`'s normalized `devflow:source-hash` contract (or size `>= 20,000` bytes -> `/overview`).
3. **Active Runs (`devflow/context/{xxx-slug}/`)**: Report `spec.md` step progress, open/fixed P0/P1 findings in `findings.md`, and `qualityGates.regular.independentReview` (`when-sensitive` / `always` -> `review.md` state, verdict, freshness; missing/stale/pending routes to `audit independent current`, never `/complete`). Note whether spec requires browser proof, `npm run test:browser`, and active interactive browser MCP availability without executing browser tools.
4. **Pending Ideas & Discoveries**: Summarize `devflow/ideas.md` pending items and open `devflow/discoveries/` if present.
5. **Git, Worktrees & Activity**: Current branch, dirty files, last commit, linked worktree / advanced-main drift, plus aggregated `devflow/.state/runs/*.json` (fallback `devflow/.state/run.json`) and per-worktree `## Handoff Summary`.

### Executive Mode (`--exec` or `leadership`)
Keep product names, ticket keys, and business impact; strip file paths and code minutiae (Slack TL;DR <80 words, Async Standup 1-2 lines, or Written Status).

### Output Shape & Next-Action Priority
Print concise labels (`Status`, `Plans`, `Current work`, `Findings`, `Git`, optional `Watch:`, `Next action:`).

**Do not restate routing rules here.** Read `../devflow-mode/reference/routing.md` and report its row for the current state — preconditions first, then the active-run table, then the idle table. Two preconditions are this skill's own repair hand-offs: an invalid `devflow/config.json` or malformed `devflow/.state/run.json` sends the user to `/devflow-help doctor`, and an idle workspace with a missing/stale/oversized overview sends them to `/overview`. When `npx nexus-devflow status --json` is available, its `nextAction.command` / `nextAction.reason` is the same decision; report that verbatim rather than re-deriving it. Name the single next command and, when the row is a stop row, say that a human decision is required next. Never emit an ambiguous pair of commands.

---

## Core Skills Sitemap (15 Core Skills) & Playbooks

- **Orchestration & Help**: `devflow-mode` (Coordinator + 5 Playbooks: `feature`, `bug-fix`, `refactor`, `discovery`, `autonomous-queue`), `devflow-help` (guide + prompt builder + status + doctor)
- **Setup & Context**: `onboard` (fresh + brownfield), `overview`
- **Pre-Flight**: `idea`, `explore` (read-only options), `discovery` (macro/micro + doc intake + ADR/glossary)
- **Delivery & Verification**: `feature` (`--preview`, `--check`), `fix`, `implement`, `check` (`guide` for manual walkthrough), `complete`, `audit` (`independent` + YAGNI), `debug` (2-track), `prototype`

## Legacy Command Routing

| Legacy Command | Replacement | Action |
| :--- | :--- | :--- |
| `/devflow`, `/devflow-status` | `/devflow-help` | Status, next action & interactive prompt guide |
| `/devflow doctor`, `/devflow-doctor` | `/devflow-help doctor` | Full setup, verify driver, playbook, and config diagnostics |
| `/autopilot`, `/continuous` | `/devflow-mode` (`--all`) | Autonomous Coordinator mode & continuous build-plan queue |
| `/adopt` | `/onboard` | Auto-detects brownfield codebase and surveys existing features |
| `/try` | `/check guide` | Generates read-only manual walkthrough |
| `/analyze`, `/grill` | `/discovery` or `/feature` | Multi-format intake & Socratic alignment |
| `/brainstorm` | `/explore` | Read-only option comparison & trade-off matrix |
| `/brief` | `/feature --preview` | Read-only scope/dependency preview before writing `spec.md` |
| `/browseros-neo` | `npx nexus-devflow skill add browseros-neo` *(or `@jakkrichm/create-nexus-devflow`)* | Opt-in E2E testing & live debug extension outside Core |
