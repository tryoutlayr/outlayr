# Outlayr

Vite+ (`vp`) is the toolchain, with pnpm underneath: never call pnpm directly. Oxlint and Oxfmt run from the `lint` and `fmt` blocks in `vite.config.ts`, with the custom rules in `packages/config/oxlint/plugin.mjs`; `docs/internals/linting.md` says which rules are off and why.

- `vp install` after pulling. `vp check --fix <paths>` formats and lints the files you touched in seconds; without paths it takes minutes on a busy machine, and CI already runs that. `vp test` runs the suites next to what you touched.
- `vp <name>` is a built-in; `vp run <name>` runs a `package.json` script or `vite.config.ts` task. `vp run -r <task>` runs it across the workspace (`--no-cache` for a real run).
- `vpx <file>` runs a TypeScript script.
- Updating one app's dependency changes that app's `package.json` only. The catalog in `pnpm-workspace.yaml` is shared with the other apps and the backend: leave it, and pin the version in the app instead of `catalog:`.
- An app's environment variables, with types and docs, are in the generated `apps/<app>/src/env.ts`. Read that, never an env file.

A rule a lint, test or hook can enforce becomes one. This file holds only what no check can.

## Documentation

`docs/internals/` keeps decisions, constraints and traps the source does not explain; `docs/operations/` keeps runbooks. Most changes need neither. Mocks, screenshots and plans go in the PR, never the repo.

Publish Terms and Privacy changes with the feature, including new subprocessors. Initial acceptance is enough for routine updates. Never schedule a policy email, wait for a notice date, or gate a feature on acknowledgment. Use the `policy-notice` skill when practices or terms change. Keep separate feature permissions intact.

## Comments

Say why: a constraint, a platform or library quirk, a race, or an invariant another file relies on.

## Testing

Write a test only if it would fail when the code breaks in a way that matters. Name the bug it catches first; if you can't, skip it. Slop: restating a constant or copy string, testing a library or what TypeScript enforces, pinning implementation details or mock call counts, smoke tests, tests for removed features, duplicates of a covered branch.

What earns a test: money math, dates and time zones, sync and conflict resolution, parsers and imports, auth, data deletion, and bugs that shipped.
