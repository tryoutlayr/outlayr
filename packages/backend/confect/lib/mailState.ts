import * as Effect from "effect/Effect";

import { DatabaseReader, DatabaseWriter } from "../_generated/services";
import type mailState from "../_generated/tables/mailState";
import mailStateTable from "../_generated/tables/mailState";
import { liveUser } from "./syncGuards";

export type MailState = typeof mailState.Doc.Type;

export const stateOf = Effect.fn("Mail.stateOf")(function* stateOf(userId: string) {
    const reader = yield* DatabaseReader;
    return yield* reader
        .table(mailStateTable)
        .get("by_userId", userId)
        .pipe(Effect.catchTags({ GetByIndexFailure: () => Effect.succeed(null) }));
});

export const saveState = Effect.fn("Mail.saveState")(function* saveState(
    userId: string,
    state: MailState | null,
    fields: Partial<Omit<MailState, "_creationTime" | "_id" | "userId">>
) {
    if ((yield* liveUser(userId)) === null) {
        return false;
    }
    const table = (yield* DatabaseWriter).table(mailStateTable);
    if (state) {
        yield* table.patch(state._id, fields);
        return true;
    }
    yield* table.insert({ language: "en", proSentAt: null, welcomedAt: null, ...fields, userId });
    return true;
});
