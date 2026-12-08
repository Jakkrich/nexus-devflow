# Contributing to Nexus-DevFlow

Thank you for helping improve Nexus-DevFlow!

## How to Contribute

1. **Report Issues**: Check existing issues before opening a new one. Use our YAML Issue Forms (`.github/ISSUE_TEMPLATE/`).
2. **Propose Changes**: Open a Pull Request from a feature branch.
3. **Run Validation**: Before submitting, ensure all maintainer validation scripts pass:
   ```bash
   npm run check
   npm run check:static
   npm test
   npm run test:routing
   npm run test:package
   ```

## Restore the installer template after `npm run check` or `npm pack`

`npm run check` runs the package smoke test, which calls `npm pack` inside
`packages/create-nexus-devflow`. That package declares a `postpack` hook that
runs `clean-template`, which deletes the generated build artifacts
`packages/create-nexus-devflow/template/` and
`packages/create-nexus-devflow/extras/` (`scripts/clean-template.ts:8,12`). A
direct `npm pack` or `npm run check` in that folder has the same effect.

After either command, restore both artifacts before testing the CLI `init`
command locally:

```bash
npm --prefix packages/create-nexus-devflow run prepare-template
```

`prepare-template` rebuilds `template/` and recreates `extras/` through
`copyExtrasSkills` (`scripts/prepare-template.ts:365`, called at line 387,
after clearing `extrasRoot` at line 380).

If you skip it, the installer fails with:

```text
Installer template is missing. Run `npm run prepare-template` before local testing.
```

This message comes from the install path inside `main` in
`packages/create-nexus-devflow/bin/create-nexus-devflow.ts:574`.

When you write a test or script that invokes the installer, run
`prepare-template` first so the template exists at the time the installer
executes.

## Isolate each task in its own worktree

Run every task in a separate Git worktree, so concurrent work never shares a
working tree.

Two of the rules below are enforced by code — and only these two.
`evaluateWorktreeGuard` (`packages/create-nexus-devflow/lib/branch-context.ts:671`)
returns `allowed: false` in just two situations:

- `branch_checked_out_in_sibling_worktree` (line 687) — the target branch is already checked out in a sibling worktree.
- `same_checkout_active_run` (line 712) — this checkout already holds a different active, fresh run.

A clean checkout with no conflicting run returns `mode: "single_active_run"`
(line 722), so the guard does **not** require a worktree. It also knows nothing
about branch or path naming, and it never inspects other tasks' files. The guard
has no production caller today — it is invoked from
`packages/create-nexus-devflow/test/branch-context.test.ts` and
`formal/check-run-isolation.ts` only, and the CLI exposes no `worktree`
subcommand.

The remaining rules are team convention, carried by the agent workflow at
`.agents/skills/implement/SKILL.md:109`, not by the guard. Follow them anyway;
they are what keeps review reproducible.

1. **One `task_key`, one branch, one worktree.** Name the branch after the
   `task_key` (for example `task_key` `DEVFLOW-EXAMPLE` uses branch
   `feat/devflow-example`) and never reuse either for a second task.
2. **Use the standard path.** Put the worktree at
   `D:\devtools\nexus-devflow-wt\<task-key>` on Windows, or the equivalent
   `<parent>/nexus-devflow-wt/<task-key>` layout on other operating systems.
3. **Never edit the main checkout.** Branch from the newest commit on `main`
   (`b7c7af6` at the time of writing), or from the branch you deliberately stack
   on, and make every change inside the worktree instead of the main checkout
   (`git worktree add -b <branch> <path> <commit>`). When a task is stacked, say
   so in its handoff — this document's own branch stacks on `93d488a`, which is
   not on `main`.
4. **Never share a worktree between two tasks.** A second task gets a second
   worktree.
5. **Commit in your own task branch before asking for review.** Leave the
   worktree clean (`git status --porcelain` prints nothing) so the reviewer can
   check exactly one commit.
6. **Keep other worktrees alone.** Treat worktrees you did not create as
   read-only, and never stage or commit files left behind in the main checkout
   by another task.

```bash
git worktree add -b feat/devflow-example ..\nexus-devflow-wt\DEVFLOW-EXAMPLE main
git -C ..\nexus-devflow-wt\DEVFLOW-EXAMPLE status --porcelain
```

## Development Workflow

- Workflow skills live in `.agents/skills/<skill>/SKILL.md`.
- Keep `.claude/skills` in sync by running `npm run sync:adapters`.
- Ensure all markdown contracts remain Thai-default for user-facing artifacts (`artifact_language: "th"`).

## License

By contributing to Nexus-DevFlow, you agree that your contributions will be licensed under its MIT License.
