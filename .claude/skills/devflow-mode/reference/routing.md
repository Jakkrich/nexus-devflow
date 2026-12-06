# Shared Next-Action Routing (`/devflow-help` ⇄ `/devflow-mode`)

**Single source of truth.** `devflow-help` and `devflow-mode` both decide "where am I, and what runs next?" from this file. Neither skill restates these rules; they only choose wording for the reader. When the two commands disagree, this file is wrong or one of them ignored it — fix it here, once.

Grounding: `npx nexus-devflow status --json` returns `nextAction.command` / `nextAction.reason` computed by `packages/create-nexus-devflow/lib/project-status-engine.ts` (`selectNextAction`). `devflow-help` reports that value; `devflow-mode` follows the same ordering. Rows below that the engine does not compute are marked *(prose-only)* — they are pre-flight advice, not machine-verified state.

## 1. Preconditions (apply first, in order, and stop there)

| # | Condition | Next action | Stop / needs a human |
| :-- | :--- | :--- | :--- |
| 1 | `AGENTS.md` still contains `<!-- devflow:onboarding-required -->` | `/onboard` | Yes — the workspace is not onboarded; nothing else is reliable |
| 2 | `devflow/config.json` is invalid (e.g. unknown key such as a stale `execution.engine`) | `/devflow-help doctor` | Yes — a human must fix the file; never guess the value |
| 3 | `devflow/.state/run.json` or the active spec/stage contract is malformed | `/devflow-help doctor` | Yes — repair the record before any work |
| 4 | No active run, and `devflow/context/project-overview.md` is missing, stale (`devflow:source-hash` mismatch), placeholder, or `>= 20,000` bytes *(prose-only)* | `/overview` | No |

A malformed `run.json` is repaired only through `doctor`'s approved `reset`; no routing row skips a precondition to reach a later stage.

## 2. Active run (`devflow/context/{xxx-slug}/` exists)

Read `spec.md` checklist, `stage.md` (`Current Stage`, `Next Action`), `findings.md`, and the review receipt. An explicit `Next Action:` in `stage.md` outranks this table; when present and not `none`, run it and stop reading here.

| Work state | Next action | Stop / needs a human |
| :--- | :--- | :--- |
| Spec drafted but not yet approved/implemented (`stage` at spec) | Guided (`execution.autoApproveSpec: false` or `workflow.stepReview: "every"`): `/feature <id>` to finish spec review. Autonomous: `/devflow-mode <id>` continues spec → implement | Guided mode waits for the human's spec approval |
| Spec approved, steps remain unchecked | `/implement <id>` when `stage.md` names `/implement`, `execution.autoApproveSpec` is `false`, or `workflow.stepReview` is `"every"`; otherwise `/devflow-mode <id>` | — |
| All steps checked, verification not persisted / incomplete | `/check <id>` | — |
| `/check` failed (`Status:** verification failed`, or `stage` says `check (Failed)`) | `/implement <id>` to repair, then `/check <id>` again | — |
| Passing check recorded but `open` P0/P1 findings exist | `/implement <id>` | — |
| P0/P1 findings marked `fixed` (repair exists, unverified) | `/audit` | Yes — a reviewer must look; `fixed` never counts as closed by itself |
| Selected independent-review gate has no current passing receipt (pending, changes-requested, or stale) | `/audit independent current` | Yes — never self-approve; `/complete` is blocked until the receipt is current |
| Verified, gates clear, completion `ready` | `/complete <id>` | Yes — Step 3 delivery gate: the human picks Squash-merge / PR, and push stays a separate decision |
| Completion `blocked` by a listed blocker (includes "Git repository is unavailable", a stale/pending review receipt, or unresolved P0/P1) | `/devflow-help doctor` | Yes — resolve the named blocker first |

## 3. No active run

| Work state | Next action | Stop / needs a human |
| :--- | :--- | :--- |
| Unchecked build-plan items, default config | `/devflow-mode` | Stops later at Option A, not here |
| Unchecked build-plan items, and the next item matches a **Spec Workbench** signal (§4) | `/feature <id>` (or `/feature <id> --preview` for read-only sizing) | Yes — spec review happens before implementation |
| Open P0/P1 blocking finding with no run | `/fix <id>` | — |
| All build-plan items checked | Milestone complete; report and stop | Yes — next milestone is a human decision |

## 4. Spec Workbench signals (idle row 2 only)

Recommend `/feature` instead of `/devflow-mode` **only** when one of these is true:

1. **Oversized / Needs Slicing** — the next item spans multiple subsystems or journeys and needs `Na`, `Nb`, `Nc` sub-features first.
2. **Spec-Ahead / Multi-Run Grooming** — the user wants specs drafted across several items, or cross-module contracts/schemas locked before coding.
3. **Taste-Heavy UI/UX or Fuzzy Rules Without Reference** — UI work with no `prototypes/` or visual reference, or business rules where a misread wastes subagent/swarm tokens.
4. **Guided / Micro-Slice / Pairing** — `execution.autoApproveSpec: false` or `workflow.stepReview: "every"`, or a 1–2 file tweak in an unfamiliar module where the user wants step-by-step control.

Never emit an ambiguous pair such as "`/devflow-mode` or `/feature`": pick one and give a one-line reason.

## 5. Stop / human-decision rows (never automated)

- `main`/`master` commit, `git merge` into `main`, `git push`, `deploy`, data deletion, `Type: Rollback` work.
- The Option A Final Delivery Gate (`delivery.gate: "option-a-evidence-packet"`): present the Evidence Packet, then stop.
- Any independent-review gate — a builder never approves its own work.

## 6. Presentation only (may differ between the two commands)

Wording, label order, verbosity, and the copy-paste prompt are per-skill. What must match is the **next command** and whether it **stops for a human**. `/devflow-help` stays read-only: it prints the action, writes no files, and starts no work. `/devflow-mode` executes the same action.
