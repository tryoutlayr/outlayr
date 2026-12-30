import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";

import type { BankEmailMessagesDoc } from "../_generated/docs";
import { DatabaseReader, DatabaseWriter, MutationCtx, Scheduler } from "../_generated/services";
import bankEmailAddressesTable from "../_generated/tables/bankEmailAddresses";
import bankEmailMessagesTable from "../_generated/tables/bankEmailMessages";
import spec from "../bankEmail.spec";
import { releaseCode } from "../bankEmailAddress";
import { refsTo } from "./refsTo";

const refs = refsTo({ bankEmail: spec });

export const addressOfUser = Effect.fn("BankEmail.addressOfUser")(function* addressOfUser(userId: string) {
    return yield* (yield* DatabaseReader)
        .table(bankEmailAddressesTable)
        .index("by_userId", (q) => q.eq("userId", userId))
        .first();
});

// Each raw email goes in a transaction of its own: together they can pass what one may read.
export const closeMessages = Effect.fn("BankEmail.closeMessages")(function* closeMessages(
    messages: readonly BankEmailMessagesDoc[],
    status: "blocked" | "dropped"
) {
    const writer = yield* DatabaseWriter;
    const scheduler = yield* Scheduler;
    for (const { _id } of messages) {
        yield* writer.table(bankEmailMessagesTable).patch(_id, { status });
        yield* scheduler.runAfter(Duration.zero, refs.internal.bankEmail.expire, { messageId: _id });
    }
});

export const openMessages = Effect.fn("BankEmail.openMessages")(function* openMessages(
    userId: string,
    sender?: string
) {
    const reader = yield* DatabaseReader;
    const groups = yield* Effect.all(
        (["queued", "waiting"] as const).map((status) =>
            reader
                .table(bankEmailMessagesTable)
                .index("by_userId_and_status", (q) => q.eq("userId", userId).eq("status", status))
                .collect()
        )
    );
    return groups.flat().filter((message) => sender === undefined || message.sender === sender);
});

/** Lets go of the address and of every email that still waits, when both are from `until` or before. */
export const endBankEmails = Effect.fn("BankEmail.endBankEmails")(function* endBankEmails(
    userId: string,
    until: number
) {
    const row = yield* addressOfUser(userId);
    if (Option.isSome(row) && row.value.createdAt <= until) {
        yield* releaseCode(yield* MutationCtx, row.value.code);
        yield* (yield* DatabaseWriter).table(bankEmailAddressesTable).delete(row.value._id);
    }
    const open = yield* openMessages(userId);
    yield* closeMessages(
        open.filter(({ receivedAt }) => receivedAt <= until),
        "dropped"
    );
});
