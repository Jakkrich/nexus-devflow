# Check verification

**Context reuse:** Reuse any required file already loaded in project instructions or the current session. Read it again only if absent, changed, or exact current bytes or line references are needed.

Verification activity was started by the dispatcher before loading this reference.

Where this sits in the workflow:

    /implement  ->  [check]  ->  /complete
    (built a       (run the app,    (only once the
     step or        prove each       done-whens are
     the feature)   done-when)       proven)

`/implement` builds and does a quick build-plus-screenshot check inline. `/check`
is the deeper, repeatable gate for when a "done when" needs the *real running app*,
not just a green build: a click that triggers a download, a route that returns a
file, a flow across screens. Run it on a single step whose done-when is
behavioral, or on the whole feature as the acceptance check before `/complete`.

The point is evidence. A passing build proves the code compiles; `/check` proves
the thing the spec promised actually happens. It changes no source and commits
nothing - it runs the app and reports what it saw.

## Input

Optional: a specific thing to check (a step, a flow, a URL). With no argument,
verify the whole current feature against every "done when" in
`devflow/context/{xxx-slug}/spec.md`.

## Step 1 - build the checklist

Read `devflow/config.json` first. A missing file means the built-in defaults
apply. If the file exists but is invalid, stop and point the user to `/devflow-help doctor`.
Configuration never grants permission to start a server or take any other action
that the project instructions or user have not authorized.
The quality-gate config controls automatic invocation only. An explicit `/check`
or `$check` request always runs.

Read `devflow/context/{xxx-slug}/spec.md`. Pull the observable "done when"
criteria from the build steps (and any acceptance notes in the Testing section).
State the finish condition up front (each observable criterion and the exact command/gate that proves it) before running checks. Turn them into a concrete checklist of claims to prove - each one a specific, observable behavior, not "it works". If the user named one thing, scope to that.

If there's no active feature spec, ask what to verify rather than guessing.

## Step 1.5 - run deterministic 3-layer code gate

Before exercising UI/CLI flows, run the executable 3-layer gate directly (first available command):

- `npx tsx scripts/tooling.ts verify-layers --json` (when `scripts/tooling.ts` exists in this repo)
- `npx nexus-devflow verify-layers --json` (in installed projects, or `npx @jakkrichm/create-nexus-devflow verify-layers --json` if an older `nexus-devflow` wrapper is cached)

This code runner detects changed-file languages, enforces each layer's named `requiredLib`, and stops immediately on failure:
1. **Layer 1:** per-language lint/typecheck
2. **Layer 2:** test cases
3. **Layer 3:** TLA+ (`tlc`) / Lean (`lake`/`lean`) formal check when guarded files or formal specs change

Persist the raw JSON output to `devflow/reports/{xxx-slug}/verify-layers.json` (excluding temp build noise) so downstream review and Option A delivery can inspect it directly.

### Single Evidence Packet per commit (reuse rule)
The packet is one file, `devflow/reports/{xxx-slug}/evidence.json`, and it is the single reference point for `/check`, `/complete`, and the Coordinator. Record each pass into it rather than writing a second report:

- `npx nexus-devflow evidence record --run-id {xxx-slug} --command "<exact command>" --outcome pass --criteria <AC-1,AC-2> --artifact devflow/reports/{xxx-slug}/<proof file> [--json]`
- `npx nexus-devflow evidence reuse --run-id {xxx-slug} --command "<exact command>" [--criteria ...] [--json]` — exits 0 when the recorded result may be reused, 1 when it must run.

Reuse is allowed only when all of these hold: the working tree has no edits affecting verification **right now** — files under `devflow/reports/` never count, and neither does the single `**Status:**` line `/check` writes into `devflow/context/{xxx-slug}/spec.md` (any other edit to that spec, such as a checklist or criteria change, does count); the exact required `command` is recorded (e.g. `npm test` cannot substitute for `npm run check`); every required criterion is covered; and each recorded `artifactPaths` entry still exists as a regular non-empty file. On top of that, either the packet's `commit` equals current `HEAD`, or the verification-relevant content is byte-identical to what was recorded (the packet stores a content fingerprint), which is what lets a gate recorded before the bookkeeping commit still be reused after it.

**Artifact paths travel with the repo.** `evidence record` stores a repo-relative path only. A `--artifact` inside the project is kept as given; one outside the project root is copied into `devflow/reports/{xxx-slug}/artifacts/` first and the copy is reported as a warning, so the packet still resolves after a clone. A path outside the project that cannot be copied is rejected with the reason instead of being recorded as an unreadable absolute path. Packets written by 3.2.1 and earlier with an absolute path stay usable — reuse reads that path as it is — but re-recording is what normalises them.

`evidence record` is bookkeeping, not verification: it saves a result **you** already observed and never runs the check. Run the gate first (`npm test`), keep its output as the artifact, then record it. `--outcome` defaults to `pass`, so state the outcome you actually saw.

A check recorded with no `--artifact` is reported as `no_artifacts_recorded` with `Re-record with --artifact <path>.`, never as a legacy report; the packet still carries its commit and command, so calling it legacy would hide the real fix.

**Recording order:** run the gate, then `evidence record` at the `HEAD` the gate actually checked, with a clean tree apart from the proof files and `/check` bookkeeping listed above — then write the verdict and commit. If the tree was dirty with real code changes at record time, commit those exact bytes before reusing; any later edit makes the packet non-reusable.

A legacy `evidence.md` stays readable, but it carries no commit/command/criteria metadata, so it is never reusable. Automated reuse never substitutes for the independent reviewer gate.

Hard stop rule: if `verify-layers` exits non-zero, **do not continue** to later layers or mark `verified`. Set `**Status:**` to `verification failed` when `failureKind === "command_failed"` (or `verification incomplete` when `failureKind === "missing_lib"`, naming the missing `requiredLib` and install hint), and hand back to `/implement`.

## Step 2 - get the app running

First inspect whether a project-local `verify` driver skill (`.agents/skills/verify/SKILL.md`, `.claude/skills/verify/SKILL.md`, or `verify-*/SKILL.md`) exists. When present, read its `Launch`, `Doctor`, and `features/README.md` map and prefer driving the real surface through that maintained driver inside an isolated workspace, port, or browser profile. When verifying multiple independent feature flows, you may fan out parallel read-only/isolated verification subagents and merge their evidence under `devflow/reports/{xxx-slug}/`.

Otherwise, use the project's real commands (see Commands in `AGENTS.md`) matching the project type:

- **Web app** - start (or reuse) the dev/preview server, then drive a real browser
  to the relevant routes. Prefer reusing an already-running server over starting a
  duplicate. If `AGENTS.md` declares `Browser tests: <command>`, run that exact
  command as repeatable evidence and use its harness for covered interactions.
  Reuse runner-owned server lifecycle instead of starting a duplicate. A green
  suite is one evidence source, not proof of claims it does not observe. If no
  command is declared but Playwright is already installed, prefer it for browser
  driving, screenshots, console errors, and failed request checks. Never install
  it from `/check`; use another real-browser evidence path and report what you
  used, or point to `/browser-tests` for later optional setup.
- **CLI** - run the actual command(s) with representative inputs.
- **Server/API** - start it and hit the endpoints.
- **Library** - exercise the public API through an example or the test command.

If a `test` command is declared in `AGENTS.md`, you may run it as *one* input, but
`/check` is broader than unit tests: it checks real behavior, which is exactly the
evidence UI and integration steps ride on instead of unit tests.

## Step 3 - exercise each claim

Drive the app to each checklist item and capture evidence as you go:

- Navigate and interact for real (click, type, submit, download) - don't assert
  from the code what the running app would do.
- Capture **screenshots** for visual/UI claims, **output** for CLI/API claims.
- Watch for **console errors and failed network requests**; a clean-looking screen
  with errors in the console is not a pass.
- Verify **side effects and cleanup**: confirm expected files, DB/state changes,
  and outputs persist where intended, and tear down only processes or temp state
  started by this verification run without deleting captured evidence.
- Persist raw command transcripts, exit codes, JSON snapshots, and UI screenshots/console checks inside `devflow/reports/{xxx-slug}/` (gitignored), and confirm `Test-Path` / `lstat` on those proof files **after** `Cleanup` completes.

With `verification.uiEvidence: "required"`, every UI claim needs direct browser
evidence, including a screenshot and the relevant console and network check. If
that evidence path is unavailable, mark the claim unverifiable instead of
passing it from build output. With `when-available`, use the strongest available
evidence and report any gap plainly.

### AC-to-Test Traceability Verification:
Cross-reference each Acceptance Criterion (`- [ ] **AC-N**`) in `spec.md` against the test suite's executed assertions and observable evidence:
- Match tagged test cases (e.g. `it('AC-1: ...')`) to their respective criteria.
- Ensure 100% of defined acceptance criteria have empirical proof before issuing a `verified` status.


## Step 4 - report

Give a short, honest verdict, one line per checklist item:

    [pass] Download PDF saves certificate-<slug>.pdf - file downloaded, opened to the cert
    [pass] Both buttons show a loading state - screenshot: loading-state.png
    [fail] PDF border missing - printBackground not set; screenshot: pdf-no-border.png
    [skip] Vercel render - can't verify locally (feature 9)

Then state the bottom line and **Evidence Packet Summary** (recording `commit` / `HEAD`, exact `command`, `outcome`, covered `criteria`, and persisted `artifactPaths` under `devflow/reports/{xxx-slug}/` as the single reference point): are all the feature's done-whens proven, or not yet.

**Write the status as part of the evidence record, not as a loose edit afterwards.** Record the packet and set the spec `**Status:**` line in the same step, then commit both together:

```text
# 1. record the gate result (writes devflow/reports/{xxx-slug}/evidence.json)
npx nexus-devflow evidence record --run-id {xxx-slug} --command "<exact command>" \
  --outcome pass --criteria <AC-1,AC-2> --artifact devflow/reports/{xxx-slug}/<proof file>

# 2. write the verdict into the spec, then commit evidence + spec + proof in ONE commit
#    devflow/context/{xxx-slug}/spec.md  ->  **Status:** verified | verification failed | verification incomplete
git add devflow/reports/{xxx-slug}/ devflow/context/{xxx-slug}/spec.md
git commit -m "chore({xxx-slug}): record verification evidence and status"
```

A packet plus a separate uncommitted status write is the shape that used to force `/complete` to re-run the gate; committing them together is what makes `/complete` reuse the same packet.

- All proven -> set the `**Status:**` line in
  `devflow/context/{xxx-slug}/spec.md` to `verified` in that same commit, then say it is ready for
  `/complete`.
- Anything failed -> set only that status line to `verification failed` in that
  same commit, then hand back to `/implement`; name what to fix. Do not fix it here.
- Anything unverifiable -> set only that status line to `verification
  incomplete`, then say why; never report it as a pass.

The status-line update is generated workflow state, not a product-source edit.
Do not change the spec, checkboxes, findings, or product files from `/check`.

## Evidence kinds

A done-when can be proven in one of three ways. Name which kind proves each
criterion, and record the artifact that carries it:

| Kind | What proves it | Artifact under `devflow/reports/{xxx-slug}/` |
| :--- | :--- | :--- |
| logic | A test or assertion exercising the code path | test output, `verify-layers.json` |
| live | The real running surface, driven by the `verify` CLI (`/check` Step 2–3) | transcripts, screenshots, response snapshots |
| evidence | A recorded artifact compared against a baseline — visual parity diff, performance trace, benchmark numbers | `visual-parity/` diff, `perf/` traces with before/after numbers |

Logic evidence alone cannot prove a visual or performance claim: a green unit
test does not show a pixel matched or a path got faster. Pick the kind that
matches the promise. When the artifact belongs to a visual-parity or
performance run, the owning playbook (`devflow-mode/playbooks/visual-parity.md`,
`devflow-mode/playbooks/perf-issue.md`) defines the exact artifact and the pass
condition.

## Rules

- **Observe product behavior, don't repair it.** `/check` changes only the
  current spec's status line as described above. It never edits product source,
  commits, or merges. Fixing is `/implement`'s job.- **Evidence or it didn't happen.** Every `pass` is backed by something observed -
  a screenshot, output, a response. No assumed passes from reading the code.
- **Honest over green.** "Couldn't verify" and "failed" are valid, useful results.
  Faking a pass defeats the entire gate.
- **Check the spec, not vibes.** Verify against the done-whens in
  `spec.md`, so "works" means what the spec said it would do.

## Formatting

Format the output to match the project's conventions in
`devflow/context/ai-interaction.md`: concise, scannable markdown, with lists for
enumerations and tables for matrices rather than dense paragraphs.
