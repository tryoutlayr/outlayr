# Confect backend layout

Hand-written backend source lives in `packages/backend/confect/`; Convex deploys `packages/backend/convex/`, which `confect codegen` mostly writes. Codegen deletes every other `.ts` file in `convex/`, so nothing hand-written can live there under a new name.

## Traps

- **A nested `NullOr` inside a union compiles to a nested union.** Convex then sees a different validator. Write `Schema.Union([A, B, Schema.Null])` flat (`confect/tables/accountDeletionJobs.ts`).
- **`compileSchema` reverses object keys.** Validators built from Effect structs (`confect/sync.ts`) validate the same values but print in reverse order. It also only types against a concrete struct, so call it per struct rather than through a generic helper.
- **`auth.ts` is a reserved name in `confect/`.** Codegen would emit `convex/auth.config.ts` from it, so the Better Auth module is `confect/lib/betterAuth.ts`. `http.ts` and `crons.ts` are reserved the same way.
- **`convex codegen` needs a deployment.** `confect codegen` runs offline, which is why `check-types` works on a clean checkout. Regenerating `convex/_generated/` needs a dev or local deployment; its output does not depend on which one.
- **`skipLibCheck` hides a stale `convex/_generated/api.d.ts`.** An import of a removed module there type-checks fine. Regenerate it whenever a module is added or removed under `convex/`.
- **The sync, ledgerCells and limits groups opt into experimental V8 context reuse.** Module state can survive a call and serve another person. Keep identity, database handles, session checks, entitlements and ledger results inside the current invocation. Check imported modules for mutable state when extending these groups.
- **Convex evaluates a function's whole module graph on every uncached query and mutation.** Only groups with context reuse skip it, so imports cost CPU per call. `_generated/refs` pulls in every group's spec and table schemas; call other groups through `refsTo` (`confect/lib/refsTo.ts`), which names only the ones a file uses.
- **Effect's clock reads 0 inside a query.** Confect gives queries a `Clock` whose unsafe accessors return 0, so logs, spans and `Effect.timed` never evict the query from the cache. Read the time with `Clock.currentTimeMillis`, which is real and evicts it like `Date.now()` does.
- **A provider call goes through `confect/lib/aiGate.ts`.** `openAiGate` is the one place that compares `aiConsent` to `AI_CONSENT_VERSION` and resolves the traced model, so a handler cannot hold a model before consent. The two background jobs (`enrichmentQueue.ts`, `groundedLookup.ts`) build their own model because they run with no caller: consent is checked where the job is enqueued or scheduled.
