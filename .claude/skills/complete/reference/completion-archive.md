# Completion archive preparation

Use this reference during normal `/complete` Step 1 and `/devflow-mode --all --merge` Step 6 after final verification and any required Check/review gates pass.

## Prepare one recoverable archive

After Complete's final gates pass, but before any logging edits, run the deterministic CLI helper from the project root (only after excluding unrelated work and Git conflicts):

```bash
npx nexus-devflow complete prepare <xxx-slug> --json
# When ready to assemble & write the archive exclusively (never overwrites):
npx nexus-devflow complete archive <xxx-slug> [--try-guide-file <path>] --json
```

*(If running in a source checkout or without `nexus-devflow` on `PATH`, use `npx @jakkrichm/create-nexus-devflow` or the repo's local CLI entrypoint.)*

`complete prepare` resolves the work branch ref, `HEAD`, local default branch ref and its current commit (requiring that default commit to be an ancestor of the work branch without fetching), and captures the verified working tree in a temporary `GIT_INDEX_FILE` (`git read-tree HEAD`, `git add -A -- .`, `git write-tree`).

This writes local Git objects, not a commit or ref, and leaves the normal index untouched. Never force-add ignored files. Dirty submodules or required ignored inputs without separately recoverable exact bytes cannot support this proof. The source tree is evidence, not approval or a substitute for any quality gate.

`complete prepare` / `complete archive` also computes `absentOptional` as an array containing only `devflow/context/{xxx-slug}/findings.md` and/or `devflow/context/{xxx-slug}/review.md` when each exact path returns `ENOENT` from `lstat`, its parents are ordinary directories, and neither `HEAD` nor `sourceTree` contains it (omitting otherwise). Ignored existing files and symlinks are not absent. Reject other paths, duplicates, or contradictions; a missing field in an older annotation proves no absence.

**The spec must use one line ending throughout.** `complete prepare` and `complete archive` refuse a `spec.md` that mixes CRLF with LF (or with lone CR), returning `mixed_line_endings` in human and `--json` output alike. The archive pins raw bytes and a raw SHA-256, and `completion-recovery.md` rebuilds them from raw, uniform-LF or uniform-CRLF candidates only, so a mixed file could not be recovered after a clone on a machine with `core.autocrlf=true`. Fix it by resaving the file with a single ending (the editor's "convert to LF" or "convert to CRLF") and running `/complete` again.

`complete archive` starts the archive with the exact raw `spec.md` bytes (`Buffer.length` and SHA-256 over the exact file bytes), appends two LF bytes and this single-line JSON comment before any `## Findings`, `## Independent review`, or `## Try it now` section:

```text
<!-- devflow:completion {"schemaVersion":1,"specBytes":123,"specSha256":"<64 hex>","branch":"refs/heads/feature/name","head":"<full SHA>","baseRef":"refs/heads/main","baseCommit":"<full SHA>","sourceTree":"<full tree SHA>","absentOptional":[]} -->
```

`baseRef` normally names the default branch (`refs/heads/main` or `refs/heads/master`). In a repository whose first branch is a feature branch there is no such ref, so `baseRef` holds the root commit SHA instead and `baseCommit` is that same SHA. A reader must treat `baseRef` as "whatever identifies the base" rather than a ref name it can pass to `git rev-parse --verify refs/...`.

It validates findings/review gates and the assembled buffer against its inputs before placing it exclusively (`wx`) at the intended absent archive path in `devflow/history/features/`, `fixes/`, or `rollbacks/`. Never overwrite an existing archive: an existing matching archive (`archive_exists`) enters recovery (`complete/reference/completion-recovery.md`); a conflicting one stops for an exact path decision. Finish plan/overview bookkeeping, update `devflow/history/HISTORY.md`, then clean up the run workspace `devflow/context/{xxx-slug}/`. Do not append sections incrementally to an existing archive during recovery.
