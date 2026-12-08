# Discovery Playbook

**Read-only investigation and design alignment before committing build scope.**

**Exit predicate:** a recorded `Proceed` / `Defer` / `Reject` decision exists — never relax it to declare done.

1. Ground in existing records (`git log`, `devflow/history/`, `devflow/decisions/`, `devflow/context/project-overview.md`) before inferring behavior from source alone.
2. Apply the **Experiment-vs-Preference Fork**: settle factual code or compatibility questions with read-only probes; reserve human questions for product scope, UX, or irreversible trade-offs (1–2 focused questions per turn).
3. Formulate 2–3 materially distinct options with a Pros/Cons/Effort comparison table; slice large initiatives using the **4 Slicing Archetypes** (`devflow/reference/slicing-archetypes.md`).
4. Persist settled terms to `devflow/context/glossary.md`, irreversible decisions to `devflow/decisions/ADR-xxx-{slug}.md`, and the discovery record to `devflow/discoveries/{DISC-ID}-{slug}/discovery.md`.
5. End with a clear `Proceed`, `Defer`, or `Reject` decision and propose `build-plan.md` edits for approval before drafting specs.

**Reply:** the options compared, the `Proceed` / `Defer` / `Reject` decision, the record path, and the proposed build-plan edits.
