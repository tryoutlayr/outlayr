import type { WorkId } from "@convex-dev/workpool";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";

import { internal } from "../convex/_generated/api";
import type { Id } from "./_generated/id";
import { FunctionImpl, GroupImpl } from "./_generated/server";
import { DatabaseReader, DatabaseWriter, MutationCtx } from "./_generated/services";
import outboundEmailsTable from "./_generated/tables/outboundEmails";
import { pool, settled } from "./emailOutbox";
import spec from "./emailOutbox.spec";

const enqueue = FunctionImpl.make(
    spec,
    "enqueue",
    Effect.fn("EmailOutbox.enqueue")(function* enqueue(row) {
        const writer = yield* DatabaseWriter;
        const emailId = yield* writer.table(outboundEmailsTable).insert(row);
        const ctx = yield* MutationCtx;
        const { expiresAt } = row;
        if (expiresAt !== undefined) {
            const expiry = yield* Effect.promise((): Promise<Id<"_scheduled_functions">> =>
                ctx.scheduler.runAt(expiresAt, internal.emailOutbox.expire, { emailId })
            );
            yield* writer.table(outboundEmailsTable).patch(emailId, { expiry });
        }
        yield* Effect.promise((): Promise<WorkId> =>
            pool.enqueueAction(
                ctx,
                internal.mailDelivery.deliver,
                { emailId },
                { context: { emailId }, onComplete: internal.emailOutbox.settled }
            )
        );
        return null;
    }, Effect.orDie)
);

const email = FunctionImpl.make(
    spec,
    "email",
    Effect.fn("EmailOutbox.email")(function* email({ emailId }) {
        return yield* (yield* DatabaseReader)
            .table(outboundEmailsTable)
            .get(emailId)
            .pipe(Effect.catchTags({ GetByIdFailure: () => Effect.succeed(null) }));
    }, Effect.orDie)
);

const expire = FunctionImpl.make(
    spec,
    "expire",
    Effect.fn("EmailOutbox.expire")(function* expire({ emailId }) {
        const row = yield* (yield* DatabaseReader)
            .table(outboundEmailsTable)
            .get(emailId)
            .pipe(Effect.catchTags({ GetByIdFailure: () => Effect.succeed(null) }));
        if (row !== null) {
            yield* (yield* DatabaseWriter).table(outboundEmailsTable).delete(emailId);
            yield* Effect.logError("[mail] not sent", "expired");
        }
        return null;
    }, Effect.orDie)
);

export default GroupImpl.make(spec).pipe(
    Layer.provide(enqueue),
    Layer.provide(email),
    Layer.provide(expire),
    Layer.provide(FunctionImpl.make(spec, "settled", settled)),
    GroupImpl.finalize
);
