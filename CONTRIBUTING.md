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
runs `clean-template` and removes `packages/create-nexus-devflow/template/`. A
direct `npm pack` or `npm run check` in that folder has the same effect.

After either command, restore the template before testing the CLI `init`
command locally:

```bash
npm --prefix packages/create-nexus-devflow run prepare-template
```

If you skip it, the installer fails with:

```text
Installer template is missing. Run `npm run prepare-template` before local testing.
```

When you write a test or script that invokes the installer, run
`prepare-template` first so the template exists at the time the installer
executes.

## Development Workflow

- Workflow skills live in `.agents/skills/<skill>/SKILL.md`.
- Keep `.claude/skills` in sync by running `npm run sync:adapters`.
- Ensure all markdown contracts remain Thai-default for user-facing artifacts (`artifact_language: "th"`).

## License

By contributing to Nexus-DevFlow, you agree that your contributions will be licensed under its MIT License.
