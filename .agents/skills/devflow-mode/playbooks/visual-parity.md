# Visual Parity Playbook

**No baseline, no parity claim. The baseline is the contract; the harness is not yours to loosen.**

**Exit predicate:** every migrated component's image diff is zero — never relax it to declare done.

**Entry point:** before step 1, take the current state and next command from `../../devflow-mode/reference/routing.md` when that file exists (read more only when present); this playbook never decides which step is next.

1. **Baseline first, and it blocks everything.** Capture the reference surface before touching a component: run `npm run test:browser` (the command declared in `AGENTS.md`, config in `playwright.config.ts`) and store the rendered output plus its diff files at `devflow/reports/{run-id}/visual-parity/` (gitignored). No baseline artifact means stop here and report `verification incomplete` — parity cannot be claimed against a reference that was never recorded.
   - If the project has no browser test yet, building the harness is a **blocking prerequisite**, not a follow-up: add the `test:browser` script and `playwright.config.ts` first, re-run step 1, and only then continue.
2. **The baseline and the harness are read-only for this run.** Never edit a snapshot, expected image, tolerance, viewport, or masking rule so the diff goes green. If the baseline itself looks wrong, stop and ask the owner which side is correct; do not "fix" the reference on your own.
3. **Fix one component per pass, shared primitives first.** Start with the shared primitive (token, theme variable, base component) all other surfaces inherit — a primitive's blocking phase must land before leaf-component passes. Change one component, re-run the diff, keep the pass small enough that a regression names a single cause.
4. **diff ≠ 0 is a failure; loop bounded.** Re-run until the per-component diff is zero, at most **3 passes**. Round 3 without zero diff: stop, report the remaining diff artifact and the three attempts' hypotheses. Never keep looping silently and never widen the tolerance to reach zero.
5. **Eyes are not evidence.** "Looks the same" is not a parity claim. The claim is the recorded diff artifact showing zero difference for that component, plus the command that produced it. Screenshots without a diff remain observation, not proof.
6. Stop at **Option A Final Human Delivery Gate** (`option-a-evidence-packet`): present one Evidence Packet per commit with the baseline path, each pass's diff artifact, the exact `test:browser` command and exit code, the components covered, and any surface you could not render. Local-only — no push, no pull request.

**Reply:** the components migrated, the diff result for each, the baseline harness location, and what's left.
