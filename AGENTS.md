# Outlayr

Vite+ (`vp`) is the toolchain; never call pnpm directly. `docs/internals/linting.md` says which lint rules are off and why.

- `vp install` after pulling. `vp check --fix <paths>` formats and lints what you touched; without paths it takes minutes, and CI runs that. `vp test` runs the suites next to what you touched.
- `vp <name>` is a built-in; `vp run <name>` runs a `package.json` script or `vite.config.ts` task, `-r` across the workspace, `--no-cache` for a real run. `vpx <file>` runs a TypeScript script.
- Updating one app's dependency changes that app's `package.json` only. The catalog in `pnpm-workspace.yaml` is shared with the other apps and the backend: leave it, and pin the version in the app instead of `catalog:`.
- An app's environment variables, with types and docs, are in the generated `apps/<app>/src/env.ts`. Read that, never an env file.

A rule a lint, test or hook can enforce becomes one. This file holds only what no check can.

## Documentation

`docs/internals/` keeps decisions, constraints and traps the source does not explain; `docs/operations/` keeps runbooks. Most changes need neither. Mocks, screenshots and plans go in the PR.

When data practices, providers, plans or terms change, use the `policy-notice` skill and publish with the feature. Never add an email, a notice date or an acknowledgment gate.

## Comments

Say why: a constraint, a platform or library quirk, a race, or an invariant another file relies on.

## Testing

Test only what would fail when the code breaks in a way that matters: money math, dates and time zones, sync and conflicts, parsers and imports, auth, data deletion, and bugs that shipped. Name the bug it catches first; if you can't, skip it. Never test copy, constants, types, libraries, mock calls, implementation details, removed features or a branch another test covers, and write no smoke tests.
