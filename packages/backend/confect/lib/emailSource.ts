import * as Effect from "effect/Effect";

import { DatabaseReader } from "../_generated/services";
import emailEntriesTable from "../_generated/tables/emailEntries";

/** An entry a bank email described as a payment between people, whose name must not leave this user's account. */
export const namesPerson = Effect.fn("EmailSource.namesPerson")(function* namesPerson(userId: string, localId: string) {
    const records = yield* (yield* DatabaseReader)
        .table(emailEntriesTable)
        .index("by_userId_and_localId", (q) => q.eq("userId", userId).eq("localId", localId))
        .collect();
    return records.some((record) => record.person);
});
