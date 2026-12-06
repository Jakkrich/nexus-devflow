# Autonomous Multi-Feature Queue Playbook (`--all` / `--max <N>` / `--merge`)

**Execute unchecked `devflow/build-plan.md` features serially in local isolation without remote pushes or deployments. `--all` selects the queue and stops at verified Evidence Packets; `--merge` separately authorizes local squash-merge.**

**Exit predicate:** every queued item has a verdict and a preserved Evidence Packet — never relax it to declare done.

Use this playbook when `/devflow-mode` (or Codex `$devflow-mode`, or legacy aliases `/autopilot`, `/continuous`) is invoked with `--all`, `--max <N>`, or `--merge`. Aliases inherit the exact same split: without `--merge`, never merge into `main`.

## Safety Boundaries
- **NEVER** push to remote repositories, deploy, publish, or delete production data.
- **NEVER** waive failing quality gates, fabricate receipts, or run on `Type: Rollback` (stop and route rollbacks to reviewed `/implement`).
- **Authorized Local Actions**:
  - **Queue without `--merge`** (`--all`, `--max <N>`, or aliases `/autopilot --all`, `/continuous` without `--merge`): Create/switch `feature/{xxx-slug}` branches and create local branch checkpoints and immutable review checkpoints. Keep `main` untouched, keep each `feature/{xxx-slug}` branch and **Evidence Packet** for user decision, and **do not** mark items as merged/completed in `devflow/build-plan.md` or `devflow/history/HISTORY.md` while awaiting delivery.
  - **Queue with `--merge`** (`--all --merge`, `--max <N> --merge`, or alias + `--merge`): Only when `--merge` is explicitly passed, archive verified items via `../../complete/reference/completion-archive.md`, squash-merge verified features onto local `main`, and delete the merged local feature branch.

## Steps
1. **Completion Screen & Preflight**: Run `../../complete/reference/completion-screen.md` first (never repeat archival/merge). Verify clean Git state, fresh `project-overview.md`, zero open/fixed P0/P1 findings, and usable `Verify` command. Record starting default-branch SHA.
2. **Select Next Leaf**: Resume an active `devflow/context/{xxx-slug}/spec.md` or pick the next ready unchecked leaf `- [ ]` in `devflow/build-plan.md` up to `continuous.maxFeatures` / `--max <N>`. Verify each queued item is ready to integrate with the receiving `main` code under existing gates; if a queued item depends on an unmerged prior item (for example under `--all` without `--merge`), preserve task scope and report the dependency stop point instead of building on an unready base.
3. **Spec & Isolate**: Create `spec.md` (splitting into `Na`, `Nb` if oversized) and work on `feature/{xxx-slug}` in an isolated worktree/branch with Strict TDD (`[TDD-Red]` -> `[TDD-Green]` -> `[TDD-Refactor]`).
4. **Evaluate `qualityGates.continuous`**:
   - Read `qualityGates.continuous` (`audit`, `independentReview`, `check`, `tryGuide`) and `review.independentExecution` from `devflow/config.json`.
   - Run deterministic `verify-layers`, real-app `verify` / `/check`, and `audit independent current` (when `independentReview` is active, spawn and wait for the fresh isolated reviewer subagent against an immutable local checkpoint; if `manual`, stop with handoff).
   - For browser-facing features, run `npm run test:browser` when declared and capture interactive browser evidence when available.
5. **Bounded Repair**: Auto-repair confirmed in-scope P0/P1 findings via a fresh subagent up to `continuous.maxRepairAttempts` (default `2`), then re-verify. Unresolved P0/P1 findings or failing gates stop the queue immediately (preserve `feature/{xxx-slug}`, findings, and Evidence Packet; never merge).
6. **Local Archive & Delivery**:
   - **With `--merge`** (verified item only; never on failure): archive to `devflow/history/features/{xxx-slug}.md`, update `build-plan.md` & `HISTORY.md`, remove `devflow/context/{xxx-slug}/`, squash-merge onto local `main`, delete the merged local branch, and continue to step 2 (up to `--max <N>` / `continuous.maxFeatures`).
   - **Without `--merge`** (`--all`, `--max <N>`, or single-feature `option-a-evidence-packet`): keep `main` unchanged, preserve `feature/{xxx-slug}` and its **Evidence Packet** (do not archive or mark merged/completed in `build-plan.md` or `HISTORY.md`), and continue to the next independent ready item up to `--max <N>` or stop on failure / unmerged dependency.
7. **Stop & Report**: If `continuous.finalIntegrationAudit` is `true` and items were merged onto `main`, run a cross-feature check from starting SHA to `HEAD`. Report starting/ending `main` SHAs, which items passed vs. failed/blocked, exact stop point, preserved `feature/{xxx-slug}` branches & Evidence Packets (or locally merged features when `--merge` was used), gate verdicts, proof paths, and explicit confirmation that no remote push occurred.

**Reply:** the starting and ending `main` SHA, per-item verdicts, the stop point, the preserved branches and Evidence Packet paths, and confirmation that no remote push occurred.
