import * as Clock from "effect/Clock";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";

import { DatabaseWriter, Scheduler } from "../_generated/services";
import mailState from "../_generated/tables/mailState";
import mailSpec from "../mail.spec";
import { stateOf } from "./mailState";
import { refsTo } from "./refsTo";
import { liveUser } from "./syncGuards";

const refs = refsTo({ mail: mailSpec });

/** Marks the account as due and starts a sync. One already running starts the next when it finishes. */
export const queueNews = Effect.fn("Mail.queueNews")(function* queueNews(userId: string) {
    const state = yield* stateOf(userId);
    if (!state?.productNews) {
        return;
    }
    const now = yield* Clock.currentTimeMillis;
    const running = (state.newsLeaseUntil ?? 0) > now;
    const nothingSent = state.productNews.choice === "no" && !state.newsEmail && !running;
    yield* (yield* DatabaseWriter).table(mailState).patch(state._id, {
        newsDueAt: nothingSent ? undefined : now,
        newsRevision: (state.newsRevision ?? 0) + 1,
        newsStage: "send",
    });
    if (!nothingSent && !running) {
        yield* (yield* Scheduler).runAfter(Duration.zero, refs.internal.mail.syncNews, { userId });
    }
});

export const refreshContact = Effect.fn("Mail.refreshContact")(function* refreshContact(userId: string) {
    const state = yield* stateOf(userId);
    if (state?.productNews?.choice === "yes" && (yield* liveUser(userId))) {
        yield* queueNews(userId);
    }
});
