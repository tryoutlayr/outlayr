/// <reference types="vite/client" />

import { ERASED_TRANSACTION } from "@outlayr/money/erase";
import { feePeriod, occurrenceFeeId, occurrenceId } from "@outlayr/money/occurrence";
import { RECURRING_TYPE } from "@outlayr/money/recurrence";
import { convexTest } from "convex-test";
import * as Struct from "effect/Struct";
import { expect, test } from "vite-plus/test";

import { internal } from "../convex/_generated/api";
import schema from "../convex/schema";

const modules = import.meta.glob("../convex/**/*.ts");
const userId = "ledger";
const updatedAt = Date.UTC(2100, 0, 1);
const source = {
    ...Struct.omit(ERASED_TRANSACTION, ["reminderLeadDays"]),
    userId,
    localId: "parent",
    deviceId: "phone",
    amount: 25,
    currency: "USD",
    date: Date.UTC(2026, 0, 1),
    day: Date.UTC(2026, 0, 1),
    month: Date.UTC(2026, 0, 1),
    note: "private",
    deletedAt: null,
    onceRecurring: true,
    updatedAt,
};

const [winner, loser] = [Date.UTC(2026, 0, 31, 22), Date.UTC(2026, 1, 1, 4)]
    .map((date) => ({ localId: occurrenceId(source.localId, new Date(date)), date, updatedAt }))
    .sort((a, b) => (a.localId < b.localId ? -1 : 1))
    .map((purchase, index) => ({ ...purchase, seq: 2 + 2 * index }));
const period = (date: number) => `${date}:${updatedAt}:1|rule/0/1/parent`;
const fee = { localId: occurrenceFeeId(loser.localId), updatedAt, seq: loser.seq + 1 };
const groups = [{ winner: { localId: winner.localId, updatedAt, seq: winner.seq }, losers: [{ ...loser, fee }] }];

async function setup() {
    const t = convexTest(schema, modules);
    await t.run(async ({ db }) => {
        await db.insert("syncState", { userId, nextSeq: 6 });
        await db.insert("transactions", { ...source, seq: 1 });
        for (const purchase of [winner, loser]) {
            const { seq } = purchase;
            await db.insert("transactions", {
                ...source,
                ...purchase,
                recurringType: RECURRING_TYPE.monthly,
                occurrencePeriod: period(purchase.date),
            });
            await db.insert("transactions", {
                ...source,
                date: purchase.date,
                seq: seq + 1,
                localId: occurrenceFeeId(purchase.localId),
                amount: 1,
                feeForId: purchase.localId,
                onceRecurring: false,
                occurrencePeriod: feePeriod(period(purchase.date)),
            });
        }
    });
    const snapshot = () =>
        t.run(async ({ db }) => ({
            entries: await db.query("transactions").collect(),
            state: await db.query("syncState").unique(),
        }));
    const apply = () => t.mutation(internal.occurrenceDuplicates.apply, { userId, dryRun: false, groups });
    return { t, snapshot, apply };
}

test("tombstones only the losing purchase and its generated fee with fresh stamps and sequences", async () => {
    const { apply, snapshot } = await setup();
    const before = await snapshot();
    await expect(apply()).resolves.toStrictEqual([
        {
            localId: loser.localId,
            outcome: "tombstoned",
            fee: { localId: occurrenceFeeId(loser.localId), updatedAt, seq: 5 },
        },
    ]);
    const { entries, state } = await snapshot();
    expect(entries.slice(0, 3)).toStrictEqual(before.entries.slice(0, 3));
    expect(entries.slice(3)).toStrictEqual(
        before.entries.slice(3).map((row, index) => ({
            ...row,
            updatedAt: updatedAt + 1,
            deletedAt: updatedAt + 1,
            seq: 6 + index,
            occurrencePeriod: `duplicate/${row.localId}`,
        }))
    );
    expect(state?.nextSeq).toBe(8);
});

test("keeps a purchase with a live tag and leaves its fee alone", async () => {
    const { t, apply, snapshot } = await setup();
    await t.run(({ db }) =>
        db.insert("transactionTags", {
            userId,
            transactionId: loser.localId,
            tagId: "tag",
            localId: "link",
            seq: 5,
            deviceId: "phone",
            deletedAt: null,
            updatedAt,
        })
    );
    const before = await snapshot();
    await expect(apply()).resolves.toStrictEqual([{ localId: loser.localId, outcome: "kept", reason: "extras" }]);
    await expect(snapshot()).resolves.toStrictEqual(before);
});

test("keeps a purchase that synced an edit after review even when the edit tied on updatedAt", async () => {
    const { t, apply, snapshot } = await setup();
    const { entries } = await snapshot();
    await t.run(({ db }) => db.patch("transactions", entries[3]._id, { note: "keep this one", seq: 6 }));
    const before = await snapshot();
    await expect(apply()).resolves.toStrictEqual([{ localId: loser.localId, outcome: "kept", reason: "changed" }]);
    await expect(snapshot()).resolves.toStrictEqual(before);
});

test("keeps the purchase when its generated fee was edited", async () => {
    const { t, apply, snapshot } = await setup();
    const { entries } = await snapshot();
    await t.run(({ db }) => db.patch("transactions", entries[4]._id, { note: "split with Ana" }));
    const before = await snapshot();
    await expect(apply()).resolves.toStrictEqual([{ localId: loser.localId, outcome: "kept", reason: "fee" }]);
    await expect(snapshot()).resolves.toStrictEqual(before);
});

test("keeps a purchase that a split loan points at", async () => {
    const { t, apply, snapshot } = await setup();
    await t.run(({ db }) =>
        db.insert("transfers", {
            userId,
            localId: "loan",
            deviceId: "phone",
            seq: 5,
            updatedAt,
            deletedAt: null,
            date: loser.date,
            day: source.day,
            month: source.month,
            dateCreated: updatedAt,
            exchangeRate: null,
            exchangeRateType: null,
            note: "",
            fromAccountId: "cash",
            fromAmount: 10,
            fromAmountUsd: 10,
            fromCurrency: "USD",
            toAccountId: "friend",
            toAmount: 10,
            toAmountUsd: 10,
            toCurrency: "USD",
            splitForId: loser.localId,
        })
    );
    const before = await snapshot();
    await expect(apply()).resolves.toStrictEqual([{ localId: loser.localId, outcome: "kept", reason: "extras" }]);
    await expect(snapshot()).resolves.toStrictEqual(before);
});

test("keeps a purchase whose generated fee synced after the review", async () => {
    const { t, snapshot } = await setup();
    const before = await snapshot();
    const reviewed = [{ ...groups[0], losers: [{ ...loser, fee: null }] }];
    await expect(
        t.mutation(internal.occurrenceDuplicates.apply, { userId, dryRun: false, groups: reviewed })
    ).resolves.toStrictEqual([{ localId: loser.localId, outcome: "kept", reason: "changed" }]);
    await expect(snapshot()).resolves.toStrictEqual(before);
});

test("reports the dry run without exposing notes, touching transactions or advancing sync", async () => {
    const { t, snapshot } = await setup();
    const before = await snapshot();
    await expect(t.action(internal.occurrenceDuplicates.run, {})).resolves.toStrictEqual({
        cursor: null,
        reports: [
            {
                userId,
                skipped: [],
                groups: [
                    {
                        winner: groups[0].winner,
                        losers: [
                            {
                                localId: loser.localId,
                                updatedAt,
                                seq: loser.seq,
                                date: loser.date,
                                amount: 25,
                                currency: "USD",
                                outcome: "tombstone",
                                fee,
                            },
                        ],
                    },
                ],
            },
        ],
    });
    await expect(snapshot()).resolves.toStrictEqual(before);
});
