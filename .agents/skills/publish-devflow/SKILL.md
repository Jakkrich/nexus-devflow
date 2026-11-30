---
name: publish-devflow
description: "[maintainer] Release, bump version, create git tag, and push to remote for Nexus-DevFlow. Enforces pre-flight safety guards, bumps 4 lockstep manifests, runs npm run check, npm test, and release-readiness verification before committing, tagging, and pushing to origin/main."
argument-hint: "[{patch|minor|major|version}] [--dry-run] [--no-push] [--verify-only] [--summary=...]"
---

# publish-devflow - Maintainer Release, Tag & NPM Publish Automation

Where this sits in the Nexus-DevFlow framework maintainer lifecycle:

    /complete  ->  /publish-devflow  ->  GitHub Actions CI/CD
    (feature       (pre-flight, bump,    (auto-publish to
     archived)      verify, tag & push)   NPM registry)

This skill is designed **strictly for maintainers of the `nexus-devflow` repository**. It automates the post-`/complete` release ceremony via `scripts/tag-release.ts` (`npm run release:tag`): validating release safety invariants, bumping lockstep package versions, running full verification gates before committing/tagging, and pushing to GitHub to trigger NPM publication.

---

## Input

- `/publish-devflow` (or `/publish-devflow patch`): Bumps patch version (e.g. `3.0.1` -> `3.0.2`). Default.
- `/publish-devflow minor`: Bumps minor version (e.g. `3.0.1` -> `3.1.0`).
- `/publish-devflow major`: Bumps major version (e.g. `3.0.1` -> `4.0.0`).
- `/publish-devflow 3.0.2`: Sets explicit semantic version number.

---

## Execution Protocol

### Step 1: Automated Pre-flight Safety Guards (`runReleasePreflight`)
Before mutating any manifest (in both normal and `--dry-run` modes), `scripts/tag-release.ts` enforces 6 mandatory gates and aborts immediately if any fail:
1. **Clean Working Tree**: `git status --porcelain` must be empty.
2. **Main Branch Only**: Active branch (`git symbolic-ref --short HEAD`) must be `main` (rejects feature branches and detached HEAD).
3. **Zero Unarchived Contexts**: `devflow/context/` must contain zero non-dot task directories (archive all runs with `/complete` first).
4. **`AI_HANDOFF.md` Lock Cleared**: If `AI_HANDOFF.md` exists, `§2 Active Lock` must contain no active rows (only `—`, `-`, `no active tasks`, or empty cells).
5. **`CHANGELOG.md` Release Section Ready**: `CHANGELOG.md` must already contain `## [<target-version>]` with real release notes plus `Migration` and `Rollback` guidance. Generic single-line `- Release v...` auto-insertion is permanently removed.
6. **Unique Git Tag**: `refs/tags/v<target-version>` must not already exist.

### Step 2: Lockstep Manifest Version Bump
Reads current version from `package.json` and updates the 4 lockstep manifests (never modifying `CHANGELOG.md`):
- `package.json` -> `"version": "<new-version>"`
- `packages/create-nexus-devflow/package.json` -> `"version": "<new-version>"`
- `packages/nexus-devflow/package.json` -> `"version": "<new-version>"` and `@jakkrichm/create-nexus-devflow` dependency
- `.nexus/nexus-devflow.json` -> `"version": "<new-version>"`

### Step 3: Multi-Lane Verification Before Commit & Tag
Runs full verification **before** creating any Git commit or tag:
- `npm run check` (`typecheck` + `scripts/check-devflow.ts`)
- `npm test` (package, overview, sandbox, run-state, and tooling suites)
- `evaluateReleaseReadiness` (`scripts/check-release-readiness.ts` semver lockstep, engines, CI matrix, doc contract, security hygiene, and tarball hygiene)

### Step 4: Git Release Commit & Annotated Tagging
Uses `execFileSync("git", [...])` array arguments (no shell string interpolation):
1. `git add package.json packages/create-nexus-devflow/package.json packages/nexus-devflow/package.json .nexus/nexus-devflow.json CHANGELOG.md`
2. `git commit -m "chore(release): bump version to v<new-version>"`
3. `git tag -a v<new-version> -m "<summary>"`

### Step 5: Push to Remote & Trigger GitHub Actions
Unless `--no-push` is passed, pushes branch and annotated tag:
```bash
git push origin main v<new-version>
```
Informs the maintainer that GitHub Actions CI/CD is triggered to publish `@jakkrichm/create-nexus-devflow` and `nexus-devflow` to NPM.

---

## Automated Maintainer Script Alternative
Execute the guarded release script directly via terminal:
```bash
npm run release:tag -- --dry-run
npm run release:tag -- patch --no-push
npm run release:tag -- minor
npm run release:tag -- 3.0.2 --summary="Release v3.0.2: ..."
npm run release:tag -- --verify-only
```
