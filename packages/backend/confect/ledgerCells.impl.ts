import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";

import { FunctionImpl, GroupImpl } from "./_generated/server";
import { MutationCtx, QueryCtx } from "./_generated/services";
import spec from "./ledgerCells.spec";
import { requireUserId } from "./lib/auth";
import { dieAsConvexError } from "./lib/convexError";
import {
    projectAccounts,
    rebuildCells,
    refreshDays,
    scheduleWindow,
    startCells,
    transferCoverage,
} from "./lib/ledgerCells";
import { projectTransactions } from "./lib/ledgerWindow";
import { dieNotProfileMember, resolveLedger } from "./lib/profileLedger";
import { refuseWhileDeleting } from "./lib/syncGuards";
import { requirePro } from "./revenuecat";

const coverage = FunctionImpl.make(
    spec,
    "transferCoverage",
    Effect.fn("LedgerCells.transferCoverageQuery")(
        function* coverage({ minimum, since }) {
            const userId = yield* requireUserId(yield* QueryCtx);
            return yield* transferCoverage(userId, since, minimum);
        },
        Effect.catchTags({ Unauthenticated: dieAsConvexError }),
        Effect.orDie
    )
);

const build = FunctionImpl.make(
    spec,
    "build",
    Effect.fn("LedgerCells.build")(
        function* build(args) {
            const ctx = yield* MutationCtx;
            const accountId = yield* requireUserId(ctx);
            const ledger = yield* resolveLedger(accountId, args.profileId);
            // Same rule as a pull: profiles are Pro, the personal ledger is free.
            if (args.profileId !== undefined) {
                yield* requirePro(ctx, ledger.ownerId);
            }
            yield* refuseWhileDeleting(accountId);
            if (ledger.joined) {
                yield* refuseWhileDeleting(ledger.ownerId);
            }
            yield* startCells(ledger.key);
            return null;
        },
        Effect.catchTags({
            AccountDeleting: dieAsConvexError,
            NotProfileMember: dieNotProfileMember,
            ProRequired: dieAsConvexError,
            Unauthenticated: dieAsConvexError,
        }),
        Effect.orDie
    )
);

const refresh = FunctionImpl.make(
    spec,
    "refresh",
    Effect.fn("LedgerCells.refresh")(function* refresh({ days, run, userId }) {
        yield* refreshDays(userId, days, run);
        return null;
    }, Effect.orDie)
);

const project = FunctionImpl.make(
    spec,
    "project",
    Effect.fn("LedgerCells.project")(function* project({ userId }) {
        const state = yield* projectAccounts(userId);
        if (!state?.cells?.building && !state?.cells?.pending) {
            yield* scheduleWindow(userId);
        }
        return null;
    }, Effect.orDie)
);

const projectWindow = FunctionImpl.make(
    spec,
    "projectWindow",
    Effect.fn("LedgerCells.projectWindow")(function* projectWindow({ userId }) {
        yield* projectTransactions(yield* MutationCtx, userId).pipe(
            Effect.catchTags({ AccountDeleting: () => Effect.void })
        );
        return null;
    }, Effect.orDie)
);

const rebuild = FunctionImpl.make(
    spec,
    "rebuild",
    Effect.fn("LedgerCells.rebuild")(function* rebuild({ step, userId }) {
        yield* rebuildCells(userId, step);
        return null;
    }, Effect.orDie)
);

export default GroupImpl.make(spec).pipe(
    Layer.provide(coverage),
    Layer.provide(build),
    Layer.provide(refresh),
    Layer.provide(project),
    Layer.provide(projectWindow),
    Layer.provide(rebuild),
    GroupImpl.finalize
);
