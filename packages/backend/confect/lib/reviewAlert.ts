import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Stream from "effect/Stream";

import { DatabaseReader, DatabaseWriter, Scheduler } from "../_generated/services";
import reviewPushTargetsTable from "../_generated/tables/reviewPushTargets";
import reviewPushSpec from "../reviewPush.spec";
import { stateOf } from "./mailState";
import { refsTo } from "./refsTo";
import { needsReviewAlert } from "./reviewPush";

const refs = refsTo({ reviewPush: reviewPushSpec });

const REVIEW_TARGET_PAGE = 20;

// The alertedAt stamp is the throttle and the race guard: a concurrent chunk sees it and schedules nothing.
export const alertReviewQueue = Effect.fn("ReviewAlert.alertReviewQueue")(function* alertReviewQueue(
    userId: string,
    count: number,
    now: number
) {
    const reader = yield* DatabaseReader;
    // A Convex query reads once, so each pass opens its own.
    const targets = () =>
        reader
            .table(reviewPushTargetsTable)
            .index("by_user_and_device", (q) => q.eq("userId", userId))
            .stream();
    const writer = yield* DatabaseWriter;
    // A switched-off row only holds the throttle, so once its day is up it goes.
    yield* targets().pipe(
        Stream.filter((target) => target.token === undefined && needsReviewAlert(target.alertedAt, now)),
        Stream.take(REVIEW_TARGET_PAGE),
        Stream.runForEach((target) => writer.table(reviewPushTargetsTable).delete(target._id))
    );
    // Filtered while reading so switched-off rows still inside their day can't crowd a live phone off the page.
    const due = yield* targets().pipe(
        Stream.filter((target) => target.token !== undefined && needsReviewAlert(target.alertedAt, now)),
        Stream.take(REVIEW_TARGET_PAGE),
        Stream.runCollect
    );
    if (due.length === 0) {
        return;
    }
    for (const target of due) {
        yield* writer.table(reviewPushTargetsTable).patch(target._id, { alertedAt: now });
    }
    const language = (yield* stateOf(userId))?.language ?? "en";
    yield* (yield* Scheduler).runAfter(Duration.zero, refs.internal.reviewPush.deliver, {
        count,
        ids: due.map((target) => target._id),
        language,
    });
});
