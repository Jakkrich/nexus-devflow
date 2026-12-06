# Bug Fix Playbook

**Every shipped fix traces to runtime reproduction. Never ship speculative belt-and-suspenders edits.**

**Exit predicate:** the original reproduction passes on the exact same surface that showed the failure — never relax it to declare done.

1. Reproduce the failure directly on the real surface using the project `verify` skill (or `/debug` Track A/B commands); capture the failing output or error trace.
2. Binary-search the root cause from observed runtime state (`/debug` / git archaeology / targeted instrumentation), ruling out hypotheses until one mechanism survives.
3. Check the **Focused-fix exception**: skip broad `/discovery` only when interfaces, state semantics, schema, concurrency, and security invariants remain untouched and a cheap repro test exists.
4. Create `devflow/context/{xxx-slug}/spec.md` (`Type: Fix`) via `/fix`, write the failing regression test first (`[TDD-Red]`), then delegate the minimal fix to an isolated subagent (`fix/{xxx-slug}` or isolated worktree).
5. Verify on the exact original surface that the failure no longer reproduces (`[TDD-Green]`), plus run `verify-layers` and `audit` for security/data-integrity fixes.
6. Stop at **Option A Final Human Delivery Gate** (`option-a-evidence-packet`): show root cause, failing vs. passing repro output, diff summary, and proof artifacts in `devflow/reports/{run-id}/`.

## Decision log

Record each attempt in `devflow/reports/{run-id}/decision.tsv` (tab-separated, gitignored) so the next attempt never retries a hypothesis that already failed.

```text
id	hypothesis	change	before	after	verdict	note
1	stale cache caused the failure	cleared cache before repro	same failure	same failure	reverted	cache did not matter
2	retry loop re-reads a deleted row	guard added at retry.ts:88	fails	fails	kept	root cause; needs a second pass
```

Columns: `id`, `hypothesis`, `change`, `before`, `after`, `verdict` (`kept` or `reverted`), `note`. Read this file before starting the next attempt; never repeat a failed hypothesis without a new reason.

**Reply:** what was broken, the root cause, the fix, the failing and passing repro output, and the Evidence Packet path.
