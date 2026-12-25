import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";

import { FunctionImpl, GroupImpl } from "./_generated/server";
import { QueryCtx } from "./_generated/services";
import spec from "./accountStatus.spec";
import { isDeleting, liveAuthUser } from "./lib/authUser";

// A group of its own: `accountDeletion` loads all of Better Auth, and these run on every MCP request and late write.
const isDeletingQuery = FunctionImpl.make(
    spec,
    "isDeleting",
    Effect.fn("AccountStatus.isDeleting")(function* checkDeletion({ userId }) {
        const ctx = yield* QueryCtx;
        return yield* Effect.promise(() => isDeleting(ctx, userId));
    })
);

const isLive = FunctionImpl.make(
    spec,
    "isLive",
    Effect.fn("AccountStatus.isLive")(function* isLive({ userId }) {
        const ctx = yield* QueryCtx;
        return (yield* Effect.promise(() => liveAuthUser(ctx, userId))) !== null;
    }, Effect.orDie)
);

export default GroupImpl.make(spec).pipe(Layer.provide(isDeletingQuery), Layer.provide(isLive), GroupImpl.finalize);
