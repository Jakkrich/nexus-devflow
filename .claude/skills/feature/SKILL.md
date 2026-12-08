---
name: feature
description: "[devflow] Preview scope (--preview), run adaptive pre-flight clarification, and write a task-isolated living spec (devflow/context/{xxx-slug}/spec.md) before review. Use for /feature, /feature --preview, or /brief."
argument-hint: "[{number, name, DISC-id, IDEA-id, or REQ-id}] [--preview] [--check]"
---

# feature - turn a build-plan feature into a buildable spec

**Context reuse:** Reuse any required file already loaded in project instructions or the current session. Read it again only if absent, changed, or exact current bytes or line references are needed.

**Activity tracking (best-effort):** When `devflow/.state/` and `run-state.mjs` exist, publish `running` with `--run-id {xxx-slug}` to `devflow/.state/runs/{xxx-slug}.json` (or `run.json` before ID allocation) per `AGENTS.md`; never block execution if unavailable.

Where this sits in the workflow:

    project-overview.md  +  build-plan.md  ->  [this skill]  ->  build
    (source of truth,        (which feature       (the spec in       (code,
     from /overview)          to build)            contexts/xxx/)      reviewed)

`build-plan.md` is intentionally high-level - one line per feature, no detail,
no ordering ceremony. All of that is this skill's job: take one listed feature,
read the full context from `project-overview.md`, and turn it into something
buildable in `devflow/context/{xxx-slug}/spec.md`.

## Multi-Run Spec-Ahead Support

`/feature` supports drafting multiple specs ahead of time. Creating a spec creates a dedicated workspace directory at `devflow/context/{xxx-slug}/` and does **not block** drafting subsequent features.

## Preview Mode (`--preview`)

When invoked with `--preview` (or legacy `/brief`), perform a strictly **read-only scope & impact preview** without creating files, touching `build-plan.md`, or allocating a Running ID:
1. Resolve the named or next unchecked item from `devflow/build-plan.md` plus relevant sections of `project-overview.md`, `glossary.md`, and affected source files/routes.
2. Summarize: Goal, dependencies (prior completed vs. missing blockers), likely affected files/modules, estimated size (`Small` / `Medium` / `Needs Split` with candidate sub-features), and key open risks.
3. End with exact recommendation (`/feature {id}` to spec now, or `/discovery {id}` if major architecture remains open) and stop.

## Input

A feature from `build-plan.md`, by number or name - e.g. `/feature 3`, `/feature 3 --preview`, `/feature "typing engine"`, or `/feature DISC-20260826-001`.

The request may also describe a genuinely new feature that is not in the build
plan yet. That goes through the new-feature intake in Step 1. Never silently add
scope to the user-owned plans.

**With no argument, build the next one.** `/feature` on its own specs the first
unchecked item in `build-plan.md`. The build plan is a checklist; finished
features are checked off, so the first unchecked item is always what's next. (If a
big item has been split into sub-items, the next unchecked sub-item is the target.)

## Step 1 - pick the target

- Given a Discovery ID or Idea ID (e.g. `/feature DISC-20260824-001` or `/feature IDEA-001`) -> import problem context, research, trade-offs, and ADRs from `devflow/discoveries/{DISC-ID}/discovery.md` or `devflow/ideas.md` into the living spec.
- Given a number or name that matches a build-plan item -> use it.
- Given a request that clearly describes a new feature with no reasonable match
  in the build plan -> follow **New-feature intake** below.
- No argument -> read `build-plan.md` top to bottom and take the first unchecked
  leaf (a plain item, or a sub-item under one that was split).

### New-feature intake

Use this path for a new product capability, not a bug or small unplanned change.
Those still belong in `/fix`.

1. Search checked and unchecked items for an existing or near-duplicate feature.
   If the wording may simply be a mistaken name, show the closest matches instead
   of creating new scope.
2. If it is genuinely new, propose one feature-sized checkbox line and where it
   belongs in `build-plan.md`. Preserve completed items and their numbering. Use
   the next unused whole number for a new top-level item. If the existing plan is
   complete, place it under an existing later milestone heading or propose a
   `## Post-MVP` heading.
3. Check whether the feature materially changes the product direction, users,
   data, stack, monetization, UI/UX, or deployment. Include exact proposed edits
   to the relevant `project-plan.md` sections only when needed. An incremental
   feature normally changes only `build-plan.md`.
4. Stop for approval before editing either user-owned plan. Show the complete
   proposed plan change, including any project-plan edits, in the review request.
5. After approval, write the plan changes, follow the installed `overview` skill
   to regenerate `devflow/context/project-overview.md`, then resume this skill
   with the newly added build-plan item as the target. If overview finds a
   contradiction or decision the user must resolve, stop there and do not spec
   against unresolved context.

The result follows the same normal loop as any other planned feature. Do not
create a second build plan or bypass overview regeneration.

**If the build plan isn't a checklist yet** - a plain list with no `- [ ]` boxes -
treat every item as unchecked: take the first item as the target, and offer to
convert the list to a checklist so progress is trackable from here on. Proceed
with the first item whether or not the user wants the conversion.

State which feature you're building before going further.

## Step 2 - size it, and split if too big

Read the target line from `build-plan.md`, then check the byte size of
`devflow/context/project-overview.md` before reading it.
At or above 20,000 bytes, stop and tell the user to run `/overview` to regenerate a compact consolidation.
Do not pull the oversized file into the conversation again. If
the overview is already present in project instructions or the current session,
use that copy and do not read it again with a tool. Otherwise, read it once for
the data model, stack, and conventions. Decide how big the feature is:

- **Small enough to build and review as one unit** -> one spec. Continue to
  Step 3.
- **Too big for one reviewable spec** -> split it. Propose a short list of
  sub-features in chat (title + one line each), let the user adjust it, then write
  those sub-items back under the parent in `build-plan.md` as an indented
  checklist (`4a`, `4b`, `4c` ...). Spec only the **first** sub-feature now; the
  rest get picked up on later `/feature` runs.
  *Use the **4 Slicing Archetypes** (`devflow/reference/slicing-archetypes.md`) to guide the split: 🛹 Skateboard (core logic first), 🎭 Facade (UI/DX mock first), 🎯 Tracer Bullet (end-to-end slice), or 🧭 Journey (workflow steps).*


Two levels of breakdown - don't confuse them:

- **Sub-features** (here) - each is big enough to stand alone: its own branch,
  spec, review-and-merge cycle, and archive entry.
- **Build steps** (in the spec, Step 3) - small diffs *within* one feature.

Worked example - "Authentication" is too big for one spec, so it splits into
sub-features in `build-plan.md`:

    - [ ] 4. Authentication
      - [ ] 4a. Registration - sign-up page + create Profile and handle
      - [ ] 4b. Login - sign-in page + session
      - [ ] 4c. Route protection - gate saving/drills/leaderboard, plus sign-out

Then *within* 4a, the build steps are small: first "registration page UI", then
"register server action + validation + redirect". The page and its logic are
steps, not separate features.

This sizing call is the skill's job, not the build plan's - that's exactly why the
build plan starts high-level.

## Adaptive Pre-Flight Clarification (Before Writing Spec)

Before creating `spec.md`, inspect the gathered context (`project-overview.md`, `glossary.md`, `devflow/decisions/`, codebase search results, and any linked `DISC-*` or `REQ-*` artifacts) for material unknowns across 4 gates:
1. **Domain Language & Boundaries**: Ambiguous entity definitions or conflicting state meanings.
2. **Data Contracts & Ownership**: Missing input/output fields, schemas, state owners, or sync vs. async flows.
3. **Scope & Boundaries**: Unclear In-Scope vs. Out-of-Scope limits or edge cases / failure modes.
4. **Auth, Data Integrity & Irreversible Trade-offs**: Trust boundaries, destructive mutations, or schema changes needing an ADR.

- **Fast Path (Context Complete)**: If codebase + planning docs + `DISC`/`REQ` already answer all 4 gates cleanly, skip questions and proceed straight to Step 3 with zero ceremony.
- **Clarify Path (Gaps Detected)**: Never guess silently, and never ask the user factual codebase/compatibility/behavior questions you can verify directly via read-only inspection or existing commands (**Experiment-vs-Preference Fork**). Ask **1–2 focused Socratic questions maximum per round** only for genuine product, scope, or irreversible architectural choices, with recommended defaults and concise rationale. Wait for user answers, persist settled terms to `devflow/context/glossary.md` and irreversible architecture decisions to `devflow/decisions/ADR-xxx-{slug}.md`, then proceed to Step 3. Direct `/feature` invocation is always **Spec-first (Spec & Slicing Workbench)**: present `spec.md` for human review, slicing, or Multi-Run Spec-Ahead and stop before `/implement` (unless the user's prompt explicitly requested both spec drafting and implementation in one turn). When `/feature` is invoked internally by `/devflow-mode`, check `execution.autoApproveSpec` in `devflow/config.json`: proceed autonomously into isolated implementation when `execution.autoApproveSpec` is `true` (default) and Step 4 critique passes with zero unresolved product/design gaps; pause for human spec approval when `execution.autoApproveSpec` is `false`.

## Step 3 - write the spec

Before review, allocate the selected feature ID's build attempt using
`reference/build-history.md`: first build 1, otherwise one greater than
the maximum proven prior attempt after all prior builds were reversed. For attempt N > 1, append `--build-N` to the slug and archive path (e.g. `086-export--build-2.md`).

For the one (sub-)feature being built now, reserve its sequential ID (`xxx-slug`) by running
`npx nexus-devflow id allocate --slug {xxx-slug}` (add `--build N` for a re-attempt). The command
holds the cross-worktree reservation lock, runs the worktree guard, writes
`devflow/context/{xxx-slug}/spec.md` and `stage.md`, and releases the lock, so two chats can never
take the same number. If that command is unavailable, fall back to the manual scan described next:
reserve using cross-worktree/branch-aware reservation (scanning `devflow/history/*`, `devflow/context/*`, linked worktrees, local `refs/heads/`, and `<gitCommonDir>/devflow-id-reservations/`) and create a dedicated workspace at `devflow/context/{xxx-slug}/`. Keep one work item per worktree/clone; if running inside a linked worktree pre-created on `feature/{xxx-slug}`, allow that empty current-worktree branch when it passes `reference/build-history.md` collision checks (zero sibling checkout lock, zero prior commits/archives). The workspace must contain `spec.md` **before** you consider the ID taken: `devflow/context` counts a directory as used only when it holds `spec.md`. Write the full living spec to
`devflow/context/{xxx-slug}/spec.md`, following `reference/feature-spec-template.md`. Also initialize `stage.md` (with `## Handoff Summary`) and `findings.md` in that folder. The first heading and build-plan identity must use this canonical form:

```markdown
# Feature: <title>

**From build-plan:** feature <id>
**Build attempt:** <positive integer>
```


Fill every section:
- Goal, Problem Statement, and In/Out of scope
- Acceptance Criteria (AC-1, AC-2, ...)
- Small build steps as atomic 2-5 min checklist items (`- [ ]`, supporting `[TDD-Red]`, `[TDD-Green]`, `[TDD-Refactor]` triplets for functional logic)
- Two-Stage Verification Strategy:
  - **Stage 1**: Spec Fidelity & Acceptance Criteria Gate
  - **Stage 2**: Technical Multi-lane quality, tests, security, and findings ledger
- Files/areas to modify, data/contracts, and notes for the AI.

**Visual or replication features need a reference image.** If the feature is
"make it look like X" - recreating an existing design, matching a mockup, or
rebuilding a Canva/Figma artifact - prose underspecifies the target and the build
will approximate it wrong. Ask the user for a screenshot or image if one isn't
already provided, save it under `devflow/reference/` (create the folder if
needed), and link it from the spec's Design reference section. Don't write a
visual spec from words alone when an image could exist.

**If `prototypes/` exists, that is your design reference.** When `/prototype` has
run, the repo holds `prototypes/theme.css` (the locked design tokens) and
`prototypes/*.html` (the visual mockups). For a UI-facing feature, link the
relevant mockups from the spec's Design reference section instead of asking for a
screenshot - they beat a flat image, since they carry the exact tokens. Treat
`theme.css` as the source of truth for colors, type, and spacing, and make the
feature's **first build step** port those tokens into the app's global stylesheet
(`@theme` for Tailwind v4, or the project's equivalent) before building components
against the mockups. The mockups are throwaway: once the look is built they get
discarded at `/complete`.

This is a draft. Don't present it yet - critique it first.

### Quality-gate and browser-evidence plan

Before finishing the draft, read `devflow/config.json` and record the effective
`qualityGates.regular.independentReview` policy in the spec. `manual` does not
activate an automatic gate, `always` does, and `when-sensitive` activates it
only when the feature touches authentication, authorization, secrets, payments,
personal data, destructive operations, dependencies, deployment, or another
security-sensitive boundary. Record the sensitivity decision and its evidence;
do not silently choose the conditional result later.

When the gate is active, add an explicit post-implementation handoff to
`audit independent current`. The receipt must be produced from a fresh reviewer
context after the final product/spec change; `/feature` only plans this handoff
and never fabricates or pre-approves a receipt.

Also inspect the repository's declared scripts and the feature behavior. If the
feature is browser-facing and `test:browser` exists, put `npm run test:browser`
in the verification matrix. Record an interactive browser MCP handoff (e.g., Playwright MCP, Chrome DevTools MCP, or `browseros-neo` if configured) for
observable UI behavior when such a tool is available. If either capability is
absent, record it as unavailable instead of installing or claiming evidence.

## Step 4 - red-team the draft, then tighten

Before the user reads it, turn on the spec yourself and try to break it. The
cheapest place to catch a scope problem or an oversized step is here, before any
code exists. Run the draft against these questions:

- **Coverage & Input Mapping.** What does this feature need that no step delivers? Run a mechanical **Input Coverage Test**: does every value this build produces, displays, or computes have a named source (input, DB column, formula, or settled decision) in the spec? Push on the
  unhappy paths the happy-path spec skipped: empty / missing / malformed input,
  the error / loading / empty states, the first-run case, failure of anything
  external it calls.
- **Visual fidelity.** If this is a look-alike or replication feature, is a
  reference image linked in the spec - or are we about to build a design blind
  from prose? If `prototypes/` exists, are the relevant mockups linked as the
  Design reference and is porting `theme.css` into the app the first build step?
  If a real design exists and nothing is captured, get it before building, not
  after the approximation lands.
- **Step size.** Would any step's diff be too big to read in one sitting? If so,
  split it - oversized steps defeat the review gate.
- **Order.** Does each step leave the app working, and depend only on earlier
  steps, never a later one? Resequence if not.
- **Contracts.** Is any type, route, or stored shape that a later feature will
  touch left undefined here? Lock it now and flag it load-bearing.
- **Scope honesty.** Is anything creeping in that belongs to a later feature? Is
  anything pushed to "out of scope" that this feature actually can't ship without?
- **Done-whens.** Is each one observable and checkable by `/check`, or is it a
  vague "it works"? Make it concrete.
- **Proportionality.** Does any proposed abstraction, dependency, service, config surface, or security mechanism lack a current requirement, or duplicate existing code/platform features? If so, remove it.
- **Testing.** Does the predicted coverage match the gate - in-scope logic gets a
  test when a `test` command is declared in `AGENTS.md`, UI/integration rides on
  screenshot + build?

Apply the fixes to `devflow/context/{xxx-slug}/spec.md`.

### Optional Spec Check Gate (`--check` / `specCheck`)

Read `qualityGates.regular.specCheck` from `devflow/config.json` (default `"manual"`).
When `--check` is passed or `specCheck` is `"always"`, run a focused verification pass against the real repository before presenting the spec:
- Confirm every existing file, symbol, script, and contract referenced in the draft exists cleanly (and mark genuinely new artifacts `[NEW]`).
- Confirm step ordering has no forward dependency, AC-to-step coverage is complete, and no Owed Decisions remain.
- Fix concrete mismatches directly in `spec.md`, then include a short **Spec Check** verdict right under **"what the critique changed"**.

- **Direct `/feature` invocation** (`/feature`, `/feature <id>`, `/feature --check`, `/feature IDEA-*`, `/feature DISC-*`): Stop after writing `devflow/context/{xxx-slug}/spec.md`, present **"what the critique changed"** (plus the **Spec Check** verdict if run), and offer `/devflow-mode {xxx-slug}` (default autonomous delivery) or `/implement {xxx-slug}` (inline step-by-step TDD) — unless the user explicitly requested implementation in the same prompt.
- **Coordinator invocation inside `/devflow-mode`**: Check `execution.autoApproveSpec` in `devflow/config.json` (default `true`). When `execution.autoApproveSpec` is `true` and no unresolved product ambiguity, missing design reference, or Spec Check mismatch remains, present a concise **"what the critique changed"** summary and proceed autonomously into isolated worktree implementation; when `execution.autoApproveSpec` is `false` (or an unresolved gap remains), stop and ask the user to review `spec.md` before building.

## Rules the spec must follow

- **Small, reviewable steps.** Each step ends with something working and a diff
  small enough to read in full. If a step's diff would be too big to review, the
  step is too big - split it. This review gate is the point.
- **Build in order.** Sequence the steps so each builds on the last and leaves
  the app working.
- **Lock data contracts early.** If a shape (type, API response, stored field) is
  used by a later feature, define it now and flag it as load-bearing.
- **Flag client vs server** and any conventions from `devflow/context/coding-standards.md`
  (for example, filtering user-scoped queries by the authenticated user's id).
- **Scope honestly.** State what is deferred so the feature stays contained.

## When a (sub-)feature is done

Check its box in `build-plan.md` (and the parent item once all its sub-items are
checked), archive the finished `devflow/context/{xxx-slug}/spec.md` to
`devflow/history/features/{xxx-slug}.md`, delete the run workspace `devflow/context/{xxx-slug}/`, then run `/feature` again for the next one.

## Formatting

Format the output to match the project's conventions in
`devflow/context/ai-interaction.md`: concise, scannable markdown, with lists for
enumerations and tables for matrices rather than dense paragraphs.
