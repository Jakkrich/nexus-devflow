# Performance Issue Playbook

**A trace from the real surface is the only start. A guess from reading source is not a measurement.**

**Exit predicate:** a post-fix number measured on the same surface as the baseline — never relax it to declare done.

**Entry point:** before step 1, take the current state and next command from `../../devflow-mode/reference/routing.md` when that file exists (read more only when present); this playbook never decides which step is next.

1. **Measure the baseline from the real surface, and keep the artifact.** Capture a real trace (profiler, timing harness, browser performance timeline, or the project's own timing command) against the real input, not a synthetic read of the source. Store it at `devflow/reports/{run-id}/perf/` (gitignored). If the path cannot be measured — no harness, no access, the surface will not run — **stop and report `measured: not possible`**. Never estimate a number.
2. **Walk the cheapest-first mantras and stop at the first that reaches the target.** Apply in this order, and re-measure after each:
   1. Stop work nobody consumes — delete the wasted call entirely.
   2. Do not repeat work already done — cache or hoist it.
   3. Do less — narrower query, smaller payload, fewer passes.
   4. Do it later — defer to idle time or lazy load.
   5. Do it when nobody is looking — batch into background or off-path.
   6. Do it concurrently — parallelize independent work.
   7. Do it cheaper — swap to a cheaper algorithm or representation.
   If a cheaper mantra already meets the target, stop: do not apply the expensive ones.
3. **Locate the surface with `/discovery` before restructuring.** For a boundary-crossing or multi-shape change (contract, schema, module split), run `/discovery` rather than redesigning inside the perf pass. Keep a perf pass behavior-preserving unless the target genuinely requires a contract change, in which case it becomes a `/feature` with its own spec.
4. **Change in TDD cadence, one unit at a time.** For each verifiable unit: `[TDD-Red]` — write the failing assertion (a timing budget, a call-count assertion, a cache-hit assertion, or the reproducing test), then `[TDD-Green]` — the minimal change that makes it pass, then `[TDD-Refactor]` — clean it up with the assertion still green. Never batch several optimizations into one unverifiable edit.
5. **Re-measure and compare numerically.** Run the same measurement command on the same input after the change and record both numbers side by side. The claim is a numeric delta (before → after, units and input named). "Faster" without two numbers is not a result. A delta inside measurement noise, an "inconclusive" reading, or a number captured from the wrong surface counts as **not passed**.
6. Stop at **Option A Final Human Delivery Gate** (`option-a-evidence-packet`): present one Evidence Packet per commit with the baseline trace path, the after trace path, the before/after numbers with units, the measurement command and exit code, the mantra(s) applied, and any behavior you could not measure. Local-only — no push, no pull request.

## Decision log

Record each attempt in `devflow/reports/{run-id}/decision.tsv` (tab-separated, gitignored) so the next attempt never retries a hypothesis that already failed.

```text
id	hypothesis	change	before	after	verdict	note
1	redundant re-render dominates	mantra 1: deleted the wasted call	1420 ms	910 ms	kept	reached target, stopped
2	narrower query would help	mantra 3: query already minimal	910 ms	910 ms	reverted	no narrower query available
```

Columns: `id`, `hypothesis`, `change`, `before`, `after`, `verdict` (`kept` or `reverted`), `note`. Read this file before starting the next attempt; never repeat a failed hypothesis without a new reason.

**Reply:** the baseline number, the post-fix number, the delta, and the artifact path.
