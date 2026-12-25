import { occurrenceFeeId } from "@outlayr/money/occurrence";
import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Struct from "effect/Struct";

import type { MutationCtx as ConvexMutationCtx } from "../convex/_generated/server";
import { FunctionImpl, GroupImpl } from "./_generated/server";
import { MutationCtx, MutationRunner, QueryCtx, QueryRunner } from "./_generated/services";
import { scheduleCellRefresh } from "./lib/ledgerCells";
import { compared, edited, planOccurrenceDuplicates, rowFields, stampKeys } from "./lib/occurrenceDuplicates";
import type { DuplicateGroup, OccurrenceRow } from "./lib/occurrenceDuplicates";
import { refsTo } from "./lib/refsTo";
import { seqCounter } from "./lib/syncGuards";
import spec from "./occurrenceDuplicates.spec";
import type { Outcome, RowsPage, UserReport, UsersPage } from "./occurrenceDuplicates.spec";

const refs = refsTo({ occurrenceDuplicates: spec });

const users = FunctionImpl.make(
    spec,
    "users",
    Effect.fn("OccurrenceDuplicates.users")(function* users({ cursor }) {
        const { db } = yield* QueryCtx;
        const result = yield* Effect.promise(() =>
            db.query("syncState").paginate({
                cursor,
                numItems: 100,
                maximumBytesRead: 2 * 1024 * 1024,
            })
        );
        return { userIds: result.page.map((row) => row.userId), cursor: result.isDone ? null : result.continueCursor };
    })
);

const rows = FunctionImpl.make(
    spec,
    "rows",
    Effect.fn("OccurrenceDuplicates.rows")(function* rows({ userId, cursor }) {
        const { db } = yield* QueryCtx;
        const result = yield* Effect.promise(() =>
            db
                .query("transactions")
                .withIndex("by_user_and_seq", (q) => q.eq("userId", userId))
                .paginate({ cursor, numItems: 200, maximumBytesRead: 2 * 1024 * 1024 })
        );
        return {
            rows: result.page.map((row) => Struct.pick(row, rowFields)),
            cursor: result.isDone ? null : result.continueCursor,
        };
    })
);

type Db = ConvexMutationCtx["db"];
type Group = typeof DuplicateGroup.Type;

const transaction = (db: Db, userId: string, localId: string) =>
    db
        .query("transactions")
        .withIndex("by_user_and_localId", (q) => q.eq("userId", userId).eq("localId", localId))
        .unique();

async function hasExtras(db: Db, userId: string, transactionId: string) {
    const tables = ["transactionSplits", "transactionAttachments", "transactionPhotos", "transactionTags"] as const;
    const extras = await Promise.all(
        tables.map((table) =>
            db
                .query(table)
                .withIndex("by_user_and_transactionId", (q) =>
                    q.eq("userId", userId).eq("transactionId", transactionId)
                )
                .filter((q) => q.eq(q.field("deletedAt"), null))
                .first()
        )
    );
    return extras.some((extra) => extra !== null);
}

async function candidates(
    db: Db,
    userId: string,
    loans: ReadonlySet<string>,
    dryRun: boolean,
    plannedWinner: Group["winner"],
    plannedLoser: Group["losers"][number]
) {
    const winner = await transaction(db, userId, plannedWinner.localId);
    const loser = await transaction(db, userId, plannedLoser.localId);
    if (winner?.deletedAt !== null || loser?.deletedAt !== null) {
        return { reason: "missing" } as const;
    }
    // A sync write can keep `updatedAt` on a tie, but it always takes a new `seq`.
    const same = (row: { updatedAt: number; seq: number } | undefined, planned: Group["winner"] | null | undefined) =>
        row?.updatedAt === planned?.updatedAt && row?.seq === planned?.seq;
    if (winner.localId === loser.localId || !same(winner, plannedWinner) || !same(loser, plannedLoser)) {
        return { reason: "changed" } as const;
    }
    if (loans.has(loser.localId) || (await hasExtras(db, userId, loser.localId))) {
        return { reason: "extras" } as const;
    }
    const fees = await db
        .query("transactions")
        .withIndex("by_user_and_feeForId", (q) => q.eq("userId", userId).eq("feeForId", loser.localId))
        .filter((q) => q.eq(q.field("deletedAt"), null))
        .take(2);
    const reviewed = plannedLoser.fee;
    if (reviewed === undefined && !dryRun) {
        return { reason: "changed" } as const;
    }
    if (reviewed !== undefined && (fees[0]?.localId !== reviewed?.localId || !same(fees[0], reviewed))) {
        return { reason: "changed" } as const;
    }
    const [fee, ...others] = fees;
    if (!fee) {
        return [loser];
    }
    if (
        others.length > 0 ||
        fee.date !== loser.date ||
        fee.localId !== occurrenceFeeId(loser.localId) ||
        edited(fee) ||
        (loser.occurrencePeriod != null && fee.occurrencePeriod == null) ||
        (await hasExtras(db, userId, fee.localId))
    ) {
        return { reason: "fee" } as const;
    }
    const match = await transaction(db, userId, occurrenceFeeId(winner.localId));
    if (
        match?.deletedAt !== null ||
        match.feeForId !== winner.localId ||
        (match.feeRate ?? null) !== (fee.feeRate ?? null) ||
        compared.some((key) => (match[key] ?? null) !== (fee[key] ?? null))
    ) {
        return { reason: "fee" } as const;
    }
    return [loser, fee];
}

const apply = FunctionImpl.make(
    spec,
    "apply",
    Effect.fn("OccurrenceDuplicates.apply")(function* apply({ userId, dryRun, groups }) {
        const { db } = yield* MutationCtx;
        const counter = yield* seqCounter(userId);
        const now = yield* Clock.currentTimeMillis;
        const instants: number[] = [];
        // Split loans have no index by charge. Deleting the charge would take the loan with it on native.
        const live = yield* Effect.promise(() =>
            db
                .query("transfers")
                .withIndex("by_user_and_deletedAt_and_date", (q) => q.eq("userId", userId).eq("deletedAt", null))
                .collect()
        );
        const loans = new Set(live.flatMap((transfer) => transfer.splitForId ?? []));
        const outcomes: (typeof Outcome.Type)[] = [];
        for (const { winner, losers } of groups) {
            for (const loser of losers) {
                const { localId } = loser;
                const checked = yield* Effect.promise(() => candidates(db, userId, loans, dryRun, winner, loser));
                if ("reason" in checked) {
                    outcomes.push({ localId, outcome: "kept", reason: checked.reason });
                    continue;
                }
                const fee = checked[1] && Struct.pick(checked[1], stampKeys);
                if (dryRun) {
                    outcomes.push({ localId, outcome: "tombstone", fee });
                    continue;
                }
                for (const row of checked) {
                    const updatedAt = Math.max(now, row.updatedAt + 1);
                    yield* Effect.promise(() =>
                        db.patch("transactions", row._id, {
                            updatedAt,
                            deletedAt: updatedAt,
                            occurrencePeriod: `duplicate/${row.localId}`,
                            seq: counter.nextSeq + instants.length,
                        })
                    );
                    instants.push(row.date);
                }
                outcomes.push({ localId, outcome: "tombstoned", fee });
            }
        }
        if (instants.length > 0) {
            yield* counter.advanceTo(counter.nextSeq + instants.length, instants);
            yield* scheduleCellRefresh(userId, counter.cells, instants);
        }
        return outcomes;
    }, Effect.orDie)
);

const batchSize = 50;
const review = Effect.fn("OccurrenceDuplicates.review")(function* review(userId: string) {
    const { runQuery } = yield* QueryRunner;
    const { runMutation } = yield* MutationRunner;
    const ledger = new Map<string, typeof OccurrenceRow.Type>();
    let cursor: string | null = null;
    do {
        const page: typeof RowsPage.Type = yield* runQuery(refs.internal.occurrenceDuplicates.rows, { userId, cursor });
        for (const row of page.rows) {
            ledger.set(row.localId, row);
        }
        ({ cursor } = page);
    } while (cursor !== null);

    const { groups, skipped } = planOccurrenceDuplicates([...ledger.values()]);
    const outcomes = new Map<string, typeof Outcome.Type>();
    for (let start = 0; start < groups.length; start += batchSize) {
        const batch = yield* runMutation(refs.internal.occurrenceDuplicates.apply, {
            userId,
            dryRun: true,
            groups: groups.slice(start, start + batchSize),
        });
        for (const outcome of batch) {
            outcomes.set(outcome.localId, outcome);
        }
    }
    return {
        userId,
        skipped,
        groups: groups.map(({ winner, losers }) => ({
            winner,
            losers: losers.map(({ localId, updatedAt, seq, date }) => {
                const row = ledger.get(localId);
                const outcome = outcomes.get(localId);
                if (!row || !outcome) {
                    throw new Error("Missing occurrence outcome");
                }
                return { ...outcome, updatedAt, seq, date, amount: row.amount, currency: row.currency };
            }),
        })),
    };
});

const run = FunctionImpl.make(
    spec,
    "run",
    // One page of ledgers per call keeps a large user base inside the action time limit. Only a dry run:
    // apply takes the reviewed groups, so a pair that synced after the review is never tombstoned.
    Effect.fn("OccurrenceDuplicates.run")(function* run({ userId, cursor }) {
        const { runQuery } = yield* QueryRunner;
        const page: typeof UsersPage.Type =
            userId === undefined
                ? yield* runQuery(refs.internal.occurrenceDuplicates.users, { cursor: cursor ?? null })
                : { userIds: [userId], cursor: null };
        const reports: (typeof UserReport.Type)[] = [];
        for (const id of page.userIds) {
            const report = yield* review(id);
            if (report.groups.length || report.skipped.length) {
                reports.push(report);
            }
        }
        return { reports, cursor: page.cursor };
    }, Effect.orDie)
);

export default GroupImpl.make(spec).pipe(
    Layer.provide(users),
    Layer.provide(rows),
    Layer.provide(apply),
    Layer.provide(run),
    GroupImpl.finalize
);
