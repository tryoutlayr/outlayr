/// <reference types="vite/client" />

import mcpTest from "@convex-dev/mcp/test";
import { LEDGER_CELLS_VERSION } from "@outlayr/money/ledger-cells";
import revenuecatTest from "convex-revenuecat/test";
import { convexTest } from "convex-test";
import type { WithoutSystemFields } from "convex/server";
import * as Effect from "effect/Effect";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import { api, internal } from "../convex/_generated/api";
import type { Doc, Id } from "../convex/_generated/dataModel";
import schema from "../convex/schema";
import type { toBankEntry } from "./banking";
import type { EmailRead } from "./lib/emailRead";
import { keyedLocalId } from "./mcpEntries";
import { accountDeletionJob, authenticatedAs, modules, seedAuthUser } from "./test.helpers";

type TxRow = WithoutSystemFields<Doc<"transactions">>;
type TransferRow = WithoutSystemFields<Doc<"transfers">>;
type World = Awaited<ReturnType<typeof world>>;

const at = (iso: string) => Date.parse(iso);
const NOW = at("2027-01-05T15:00:00Z");
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

const ACCOUNTS = [
    ["banesco", "Banesco 4821", "VES"],
    ["mercantil", "Mercantil 7305", "VES"],
    ["chase", "Chase 1188", "USD"],
    ["wise", "Wise 6640", "USD"],
    ["payoneer", "Payoneer", "USD"],
    ["belo", "belo", "USDC"],
] as const;

let seq = 0;
const envelope = (localId: string, userId: string) => {
    seq += 1;
    return { deletedAt: null, deviceId: "phone", localId, seq, updatedAt: 1, userId };
};

const world = async (extra: readonly (readonly [string, string, string])[] = []) => {
    const t = convexTest(schema, modules);
    mcpTest.register(t);
    revenuecatTest.register(t);
    const owner = await seedAuthUser(t);
    const { userId } = owner;
    await t.run(async (ctx) => {
        for (const [localId, income] of [
            ["spending", false],
            ["salary", true],
        ] as const) {
            await ctx.db.insert("categories", {
                ...envelope(localId, userId),
                color: null,
                dateCreated: null,
                emoji: null,
                icon: null,
                income,
                name: localId,
                parentId: null,
                sortOrder: 0,
            });
        }
        for (const [localId, name, currency] of [...ACCOUNTS, ...extra]) {
            await ctx.db.insert("accounts", {
                ...envelope(localId, userId),
                currency,
                customColor: null,
                dateCreated: 0,
                emoji: null,
                icon: null,
                imageColor: null,
                imageKey: null,
                initialBalance: 0,
                initialBalanceDate: 0,
                initialBalanceUsd: 0,
                kind: "asset",
                name,
                sortOrder: 0,
            });
        }
        await ctx.db.insert("syncState", {
            cells: { building: false, run: 0, version: LEDGER_CELLS_VERSION },
            nextSeq: 1000,
            userId,
        });
    });
    return { asUser: authenticatedAs(t, owner), owner, t, userId };
};

const card = (fields: Partial<EmailRead> = {}): EmailRead => ({
    channel: "card",
    concept: null,
    counterparty: "Corner Bakery",
    fee: null,
    from: { bank: "Chase", digits: "1188" },
    kind: "out",
    localTime: null,
    money: { amount: 18.4, currency: "USD" },
    received: null,
    reference: null,
    to: null,
    toSelf: null,
    ...fields,
});

const wire = (fields: Partial<EmailRead> = {}) => card({ channel: "bankTransfer", counterparty: null, ...fields });

interface Envelope {
    bank?: string;
    sentAt?: number;
    trust?: "unverified" | "verified";
}

const send = ({ t, userId }: World, messageKey: string, read: EmailRead, mail: Envelope = {}) =>
    t.mutation(internal.emailFiling.fileEmailRead, {
        bank: read.from?.bank ?? "Chase",
        messageKey,
        read,
        sentAt: NOW - HOUR,
        trust: "verified",
        userId,
        ...mail,
    });

const rows = ({ t }: World) => t.run((ctx) => ctx.db.query("transactions").collect());
const live = async (w: World) => (await rows(w)).filter((row) => row.deletedAt === null);
const transfers = async ({ t }: World) =>
    (await t.run((ctx) => ctx.db.query("transfers").collect())).filter((row) => row.deletedAt === null);
const records = ({ t }: World) => t.run((ctx) => ctx.db.query("emailEntries").collect());
const questions = ({ asUser }: World) => asUser.query(api.emailFiling.moveQuestions, {});

const question = async (w: World) => {
    const [first, ...rest] = await questions(w);
    if (first === undefined || rest.length > 0) {
        throw new Error("expected exactly one open question");
    }
    return first;
};

const reply = (w: World, id: Id<"emailEntries">, answer: (typeof api.emailFiling.answerMove)["_args"]["answer"]) =>
    w.asUser.mutation(api.emailFiling.answerMove, { answer, id });

/** What each account gained or lost, and what counts as income or spending: the numbers a misfiled email breaks. */
const books = async (w: World) => {
    const balance: Record<string, number> = {};
    const add = (id: string | null | undefined, amount: number) => {
        const key = id ?? "none";
        balance[key] = Math.round(((balance[key] ?? 0) + amount) * 100) / 100;
    };
    let income = 0;
    let spent = 0;
    for (const row of await live(w)) {
        add(row.accountId, row.income ? row.amount : -row.amount);
        if (row.income) {
            income += row.amount;
        } else {
            spent += row.amount;
        }
    }
    for (const move of await transfers(w)) {
        add(move.fromAccountId, -move.fromAmount);
        add(move.toAccountId, move.toAmount);
    }
    return { balance, income, spent };
};

const insertRow = (w: World, localId: string, fields: Partial<TxRow> = {}) =>
    w.t.run((ctx) =>
        ctx.db.insert("transactions", {
            ...envelope(localId, w.userId),
            accountId: "chase",
            amount: 18.4,
            amountUsd: 18.4,
            categoryId: "spending",
            currency: "USD",
            customColor: null,
            date: NOW - HOUR,
            day: at("2027-01-05T00:00:00Z"),
            details: null,
            emoji: null,
            exchangeRate: 1,
            exchangeRateType: null,
            icon: null,
            imageColor: null,
            imageKey: null,
            income: false,
            month: at("2027-01-01T00:00:00Z"),
            note: "Corner Bakery",
            onceRecurring: false,
            recurringCoefficient: 1,
            recurringEndDate: null,
            recurringType: 0,
            ...fields,
        })
    );

const insertTransfer = (w: World, fields: Partial<TransferRow> = {}) =>
    w.t.run((ctx) =>
        ctx.db.insert("transfers", {
            ...envelope("typed-move", w.userId),
            date: NOW - HOUR,
            dateCreated: NOW - HOUR,
            day: at("2027-01-05T00:00:00Z"),
            exchangeRate: 1,
            exchangeRateType: null,
            fromAccountId: "chase",
            fromAmount: 250,
            fromAmountUsd: 250,
            fromCurrency: "USD",
            month: at("2027-01-01T00:00:00Z"),
            note: "Savings",
            toAccountId: "wise",
            toAmount: 250,
            toAmountUsd: 250,
            toCurrency: "USD",
            ...fields,
        })
    );

/** A phone saving the row again, as an edit in the app does. */
const edit = async (w: World, localId: string, fields: Partial<TxRow>) => {
    const row = (await rows(w)).find((candidate) => candidate.localId === localId);
    if (row === undefined) {
        throw new Error("expected a row to edit");
    }
    await w.t.run((ctx) => ctx.db.patch(row._id, { ...fields, deviceId: "phone", updatedAt: row.updatedAt + 1000 }));
};

type BankTx = Parameters<typeof toBankEntry>[1];

const bankTx = (fields: Partial<BankTx> = {}): BankTx => ({
    accountId: "acct_1",
    amountMinor: -1840,
    currency: "USD",
    description: "CORNER BAKERY",
    id: "tx_1",
    status: "posted",
    transactedAt: at("2027-01-05T12:00:00Z"),
    ...fields,
});

/** Chase linked as a bank account, reporting each batch in turn. */
const sync = async (w: World, ...batches: BankTx[][]) => {
    const id = await w.t.run((ctx) =>
        ctx.db.insert("bankAccounts", {
            accountId: "acct_1",
            filesInto: "chase",
            institution: "Chase",
            kind: "credit",
            last4: "1188",
            linkedAt: 1,
            name: "Everyday",
            provider: "stripe",
            status: "active",
            userId: w.userId,
        })
    );
    const lease = await w.t.mutation(internal.banking.claimPull, { id });
    if (lease === null) {
        throw new Error("expected a lease");
    }
    for (const txs of batches) {
        await w.t.mutation(internal.banking.fileTransactions, { id, lease, txs });
    }
};

const only = async (w: World) => {
    const [row, ...rest] = await live(w);
    if (row === undefined || rest.length > 0) {
        throw new Error("expected exactly one live entry");
    }
    return row;
};

beforeEach(() => {
    vi.useFakeTimers({ now: NOW });
});

afterEach(() => {
    vi.useRealTimers();
});

describe("one email, one entry", () => {
    it("files an unreviewed entry with the fee in the amount and in the note, and advances the ledger", async () => {
        const w = await world();

        const outcome = await send(w, "m1", card({ concept: "Order 12", fee: 0.35 }));

        const row = await only(w);
        expect(outcome).toStrictEqual({ asks: false, entryId: row.localId, kind: "filed" });
        expect(row).toMatchObject({
            accountId: "chase",
            amount: 18.75,
            categoryId: "spending",
            details: "Order 12 · Fee: 0.35 USD",
            income: false,
            note: "Corner Bakery",
            seq: 1000,
            unreviewed: true,
        });
        const [state, scheduled] = await w.t.run(async (ctx) => [
            await ctx.db.query("syncState").first(),
            await ctx.db.system.query("_scheduled_functions").collect(),
        ]);
        expect(state?.nextSeq).toBe(1001);
        expect(scheduled.map(({ name }) => name).join(" ")).toContain("ledgerCells");
    });

    it("does nothing on a retry, not even bring back an entry the user deleted", async () => {
        const w = await world();
        await send(w, "m1", card());
        const row = await only(w);

        await expect(send(w, "m1", card())).resolves.toStrictEqual({ kind: "done" });
        await expect(live(w)).resolves.toHaveLength(1);

        await edit(w, row.localId, { deletedAt: NOW });
        await expect(send(w, "m1", card())).resolves.toStrictEqual({ kind: "done" });
        await expect(live(w)).resolves.toHaveLength(0);
    });

    it("never overwrites what the user changed, whichever copy arrives next", async () => {
        const w = await world();
        const read = card({ localTime: "2027-01-05T09:12" });
        await send(w, "m1", read, { trust: "unverified" });
        await edit(w, (await only(w)).localId, { amount: 9, note: "Shared breakfast", unreviewed: false });

        await send(w, "m1", read);
        await send(w, "m2", read);

        await expect(only(w)).resolves.toMatchObject({ amount: 9, note: "Shared breakfast" });
    });

    it.each([
        ["the same reference", { reference: "00778812" }, { reference: "778812" }],
        ["the same minute on the bank's clock", { localTime: "2027-01-05T09:12" }, { localTime: "2027-01-05T09:12" }],
    ])("files a bank email forwarded twice once, by %s", async (_name, first, second) => {
        const w = await world();
        await send(w, "auto", card(first));

        await expect(send(w, "by-hand", card(second), { sentAt: NOW - 10 * MINUTE })).resolves.toStrictEqual({
            kind: "done",
        });

        await expect(live(w)).resolves.toHaveLength(1);
    });

    it("still knows the second copy after the user deleted the entry", async () => {
        const w = await world();
        const read = card({ reference: "778812" });
        await send(w, "auto", read);
        await edit(w, (await only(w)).localId, { deletedAt: NOW });

        await send(w, "by-hand", read, { sentAt: NOW - 5 * MINUTE });

        await expect(live(w)).resolves.toHaveLength(0);
    });

    it.each([
        ["references", { reference: "778812" }, { reference: "778813" }],
        ["times", { localTime: "2027-01-05T09:12" }, { localTime: "2027-01-05T09:19" }],
        ["shops", { localTime: "2027-01-05T09:12" }, { counterparty: "Book Nook", localTime: "2027-01-05T09:12" }],
        [
            "cards",
            { localTime: "2027-01-05T09:12" },
            { from: { bank: "Wise", digits: "6640" }, localTime: "2027-01-05T09:12" },
        ],
    ])("keeps two equal purchases told apart by their %s", async (_name, first, second) => {
        const w = await world();

        await send(w, "m1", card(first), { sentAt: NOW - 9 * MINUTE });
        await send(w, "m2", card(second), { sentAt: NOW - 5 * MINUTE });

        await expect(books(w)).resolves.toMatchObject({ spent: 36.8 });
    });
});

describe("an alert that names no shop", () => {
    const nameless = card({
        counterparty: null,
        from: { bank: "Banesco", digits: "4821" },
        localTime: "2027-01-05T09:12",
        money: { amount: 1250.5, currency: "VES" },
        reference: "00778812",
    });

    it("is filed for review under its category's name, not the bank's", async () => {
        const w = await world();

        await expect(send(w, "m1", nameless, { trust: "unverified" })).resolves.toMatchObject({ kind: "filed" });

        await expect(only(w)).resolves.toMatchObject({ accountId: "banesco", note: "spending", unreviewed: true });
        await expect(w.t.run((ctx) => ctx.db.query("enrichmentJobs").collect())).resolves.toHaveLength(0);
    });

    it("still files once, and keeps two equal purchases", async () => {
        const w = await world();
        await send(w, "auto", nameless);
        await send(w, "by-hand", nameless, { sentAt: NOW - 5 * MINUTE, trust: "unverified" });
        await send(w, "other", { ...nameless, reference: "00778813" });

        await expect(live(w)).resolves.toHaveLength(2);
    });
});

describe("the account", () => {
    it.each([
        ["two accounts at the bank", { bank: "Chase", digits: null }],
        ["digits the ledger does not know", { bank: "Chase", digits: "9090" }],
        ["a bank the ledger does not hold", { bank: "Santander", digits: "5512" }],
    ])("is left for the user with %s", async (_name, from) => {
        const w = await world([["chase-2", "Chase 2299", "USD"]]);

        await send(w, "m1", card({ from }));

        await expect(only(w)).resolves.toMatchObject({ accountId: null });
    });

    it("is found by its last digits when the bank holds two", async () => {
        const w = await world([["chase-2", "Chase 2299", "USD"]]);

        await send(w, "m1", card({ from: { bank: "Chase", digits: "2299" } }));

        await expect(only(w)).resolves.toMatchObject({ accountId: "chase-2" });
    });

    it("is not the bolívar one for a dollar payment at the same bank", async () => {
        const w = await world();

        await send(w, "m1", card({ from: { bank: "Banesco", digits: null } }));

        await expect(only(w)).resolves.toMatchObject({ accountId: null });
    });
});

describe("the bank's clock", () => {
    it("puts a late-night Venezuelan payment on the day it was made", async () => {
        const w = await world();

        await send(
            w,
            "m1",
            card({
                from: { bank: "Banesco", digits: "4821" },
                localTime: "2027-01-04T23:40",
                money: { amount: 900, currency: "VES" },
            }),
            { sentAt: at("2027-01-05T09:00:00Z") }
        );

        await expect(only(w)).resolves.toMatchObject({ date: at("2027-01-05T03:40:00Z") });
    });

    it("ignores a clock that was misread", async () => {
        const w = await world();

        await send(w, "m1", card({ localTime: "2026-01-05T09:12" }));

        await expect(only(w)).resolves.toMatchObject({ date: NOW - HOUR });
    });
});

describe("an entry that is already there", () => {
    it.each([
        [
            "a phone notification",
            { accountId: null, date: NOW - HOUR - 4 * MINUTE, note: "CORNER BKRY 04", unreviewed: true },
        ],
        ["one typed by hand a while later", { date: NOW - HOUR + 2 * HOUR - 65 * MINUTE }],
        ["one logged by an assistant for the day", { date: at("2027-01-05T12:00:00Z"), deviceId: "mcp" }],
        [
            "a bank-synced one with only a date",
            { date: at("2027-01-04T12:00:00Z"), deviceId: "bank", unreviewed: true },
        ],
    ])("is linked, not repeated: %s", async (_name, fields) => {
        const w = await world();
        await insertRow(w, "existing", fields);

        await expect(send(w, "m1", card())).resolves.toStrictEqual({
            entryId: "existing",
            kind: "linked",
            transferId: null,
        });

        await expect(only(w)).resolves.toMatchObject({ accountId: "chase", amount: 18.4, localId: "existing" });
    });

    it("matches the amount without the fee, which is all a notification shows", async () => {
        const w = await world();
        await insertRow(w, "existing", { unreviewed: true });

        await expect(send(w, "m1", card({ fee: 0.5 }))).resolves.toMatchObject({ kind: "linked" });
        await expect(books(w)).resolves.toMatchObject({ balance: { chase: -18.9 } });
    });

    it("keeps the amount the user confirmed when the email reports a fee", async () => {
        const w = await world();
        await insertRow(w, "existing", { unreviewed: false });

        await send(w, "m1", card({ fee: 0.5 }));

        await expect(only(w)).resolves.toMatchObject({ amount: 18.4 });
    });

    it.each([
        ["another shop's hours apart", { date: NOW - 4 * HOUR, note: "Book Nook" }],
        ["a notification hours earlier", { date: NOW - 4 * HOUR, unreviewed: true }],
        ["one on another account", { accountId: "wise" }],
        ["one in another currency", { currency: "EUR" }],
        ["income", { categoryId: "salary", income: true }],
    ])("is kept apart from the email when it is %s", async (_name, fields) => {
        const w = await world();
        await insertRow(w, "existing", fields);

        await expect(send(w, "m1", card())).resolves.toMatchObject({ kind: "filed" });

        await expect(live(w)).resolves.toHaveLength(2);
    });

    it("answers for one email only, so the second of two equal purchases is filed", async () => {
        const w = await world();
        await insertRow(w, "existing", { unreviewed: true });

        await send(w, "m1", card({ reference: "778812" }));
        await send(w, "m2", card({ reference: "778813" }), { sentAt: NOW - HOUR + 3 * MINUTE });

        await expect(live(w)).resolves.toHaveLength(2);
    });

    it("is the email's own when the bank syncs the purchase later", async () => {
        const w = await world();
        await send(w, "m1", card());
        const row = await only(w);

        await sync(w, [bankTx()]);

        await expect(only(w)).resolves.toMatchObject({ localId: row.localId });
    });
});

const outgoing = wire({
    from: { bank: "Chase", digits: "1188" },
    money: { amount: 250, currency: "USD" },
    to: null,
});
const incoming = wire({
    from: null,
    kind: "in",
    money: { amount: 250, currency: "USD" },
    to: { bank: "Wise", digits: "6640" },
});

describe("moves between the user's own accounts", () => {
    it.each([
        ["the money leaves first", [outgoing, incoming]],
        ["the money lands first", [incoming, outgoing]],
    ])("become one transfer when %s", async (_name, reads) => {
        const w = await world();
        const [first, second] = reads;
        if (first === undefined || second === undefined) {
            throw new Error("expected two emails");
        }

        await send(w, "m1", first, { bank: "Chase" });
        await expect(send(w, "m2", second, { bank: "Wise", sentAt: NOW - 50 * MINUTE })).resolves.toMatchObject({
            kind: "joined",
        });

        await expect(books(w)).resolves.toStrictEqual({ balance: { chase: -250, wise: 250 }, income: 0, spent: 0 });
        // The push guard needs these to stop a phone from bringing the two entries back.
        await expect(w.t.run((ctx) => ctx.db.query("convertedPayments").collect())).resolves.toHaveLength(2);
        await expect(questions(w)).resolves.toStrictEqual([]);
    });

    it("keep a same-currency fee as the transfer's own fee entry", async () => {
        const w = await world();
        await send(w, "m1", { ...outgoing, fee: 3 });

        await send(w, "m2", incoming, { bank: "Wise" });

        await expect(books(w)).resolves.toStrictEqual({ balance: { chase: -253, wise: 250 }, income: 0, spent: 3 });
        const [move] = await transfers(w);
        expect(move?.note).toBe("");
        await expect(only(w)).resolves.toMatchObject({ amount: 3, categoryId: null, transferId: move?.localId });
    });

    it("survive a day apart only with a shared reference", async () => {
        const w = await world();
        const late = { bank: "Wise", sentAt: NOW };
        await send(w, "a1", { ...outgoing, reference: "0044556677" }, { sentAt: NOW - DAY });
        await send(w, "a2", { ...incoming, reference: "556677" }, late);
        await expect(transfers(w)).resolves.toHaveLength(1);

        const other = await world();
        await send(other, "b1", outgoing, { sentAt: NOW - DAY });
        await send(other, "b2", incoming, late);
        await expect(transfers(other)).resolves.toHaveLength(0);
    });

    it("are left to the user when two halves are equal", async () => {
        const w = await world();
        await send(w, "m1", { ...outgoing, reference: "111100" });
        await send(w, "m2", { ...outgoing, reference: "222200" });

        await expect(send(w, "m3", incoming, { bank: "Wise" })).resolves.toMatchObject({ asks: true, kind: "filed" });

        await expect(transfers(w)).resolves.toHaveLength(0);
    });

    it("are not assumed from a card purchase and a payment received at the same moment", async () => {
        const w = await world();
        await send(w, "m1", { ...outgoing, channel: "card", counterparty: "Corner Bakery" });

        await send(w, "m2", incoming, { bank: "Wise" });

        await expect(transfers(w)).resolves.toHaveLength(0);
        await expect(books(w)).resolves.toMatchObject({ income: 250, spent: 250 });
    });

    it("need the user when the other half is only a phone notification", async () => {
        const w = await world();
        await insertRow(w, "landed", {
            accountId: "wise",
            amount: 250,
            categoryId: "salary",
            income: true,
            note: "Money received",
            unreviewed: true,
        });

        await expect(send(w, "m1", outgoing)).resolves.toMatchObject({ asks: true, kind: "filed" });
        const { id } = await question(w);
        await reply(w, id, { fromAccountId: "chase", kind: "move", toAccountId: "wise" });

        await expect(books(w)).resolves.toStrictEqual({ balance: { chase: -250, wise: 250 }, income: 0, spent: 0 });
    });

    it("leave alone a half the user already shaped", async () => {
        const w = await world();
        await send(w, "m1", outgoing);
        await edit(w, (await only(w)).localId, { note: "Rent", unreviewed: false });

        await expect(send(w, "m2", incoming, { bank: "Wise" })).resolves.toMatchObject({ asks: true, kind: "filed" });

        await expect(transfers(w)).resolves.toHaveLength(0);
        expect((await live(w)).map((row) => row.note)).toContain("Rent");
    });

    it("come from one email that names both accounts by their digits", async () => {
        const w = await world();

        await expect(send(w, "m1", { ...outgoing, to: { bank: "Wise", digits: "6640" } })).resolves.toMatchObject({
            kind: "joined",
        });
        // The other bank's own email about the same money must not add it again.
        await expect(send(w, "m2", incoming, { bank: "Wise" })).resolves.toMatchObject({ kind: "linked" });

        await expect(books(w)).resolves.toStrictEqual({ balance: { chase: -250, wise: 250 }, income: 0, spent: 0 });
    });

    it("are not filed again when the bank sync reports one side later", async () => {
        const w = await world();
        await send(w, "m1", { ...incoming, from: { bank: "Chase", digits: "1188" } }, { bank: "Wise" });
        const tx = bankTx({ amountMinor: -25_000, description: "TRANSFER TO WISE" });

        // Pending, settled, void, then replaced: all one leg. An equal payment after that is its own.
        await sync(
            w,
            [{ ...tx, status: "pending" }],
            [tx],
            [
                { ...tx, status: "void" },
                { ...tx, id: "tx_2" },
            ],
            [{ ...tx, description: "RENT", id: "tx_3" }]
        );

        await expect(books(w)).resolves.toStrictEqual({
            balance: { chase: -500, wise: 250 },
            income: 0,
            spent: 250,
        });
        await expect(live(w)).resolves.toMatchObject([{ note: "RENT" }]);
    });

    it("do not swallow a move to another of the user's accounts", async () => {
        const w = await world();
        await insertTransfer(w);

        await send(w, "m1", { ...outgoing, to: { bank: "Payoneer", digits: null } });

        await expect(books(w)).resolves.toMatchObject({ spent: 250 });
    });

    it("do not swallow a card purchase of the same amount", async () => {
        const w = await world();
        await insertTransfer(w);

        await expect(send(w, "m1", card({ money: { amount: 250, currency: "USD" } }))).resolves.toMatchObject({
            kind: "filed",
        });
    });

    it.each([
        ["the bank's word that it is the user's own", { toSelf: true }],
        ["a bank the user also has", { to: { bank: "Wise", digits: null } }],
    ])("are only a question with %s", async (_name, hint) => {
        const w = await world();

        await expect(send(w, "m1", { ...outgoing, ...hint })).resolves.toMatchObject({ asks: true, kind: "filed" });

        await expect(transfers(w)).resolves.toHaveLength(0);
        await expect(books(w)).resolves.toMatchObject({ spent: 250 });
    });

    it("answer to a transfer the user typed first, once per email", async () => {
        const w = await world();
        await insertTransfer(w);

        await expect(send(w, "m1", { ...outgoing, reference: "111100" })).resolves.toMatchObject({
            kind: "linked",
            transferId: "typed-move",
        });
        await send(w, "m2", incoming, { bank: "Wise" });
        await expect(live(w)).resolves.toHaveLength(0);

        await expect(send(w, "m3", { ...outgoing, reference: "222200" })).resolves.toMatchObject({ kind: "filed" });
    });
});

describe("answering a question", () => {
    it("turns the entry into a transfer, taking the income the other bank reported with it", async () => {
        const w = await world();
        await send(w, "m1", { ...outgoing, toSelf: true });
        await insertRow(w, "landed", {
            accountId: "wise",
            amount: 250,
            categoryId: "salary",
            income: true,
            note: "In",
        });

        const { id } = await question(w);
        await expect(
            reply(w, id, { fromAccountId: "chase", kind: "move", toAccountId: "wise" })
        ).resolves.toStrictEqual({ kind: "done" });

        await expect(books(w)).resolves.toStrictEqual({ balance: { chase: -250, wise: 250 }, income: 0, spent: 0 });
        await expect(
            reply(w, id, { fromAccountId: "chase", kind: "move", toAccountId: "wise" })
        ).resolves.toStrictEqual({ kind: "changed" });
    });

    it("keeps the entry when it was a payment", async () => {
        const w = await world();
        await send(w, "m1", { ...outgoing, toSelf: true });

        const { id } = await question(w);
        await reply(w, id, { kind: "notMove" });

        await expect(books(w)).resolves.toMatchObject({ balance: { chase: -250 }, spent: 250 });
        await expect(questions(w)).resolves.toStrictEqual([]);
    });

    it("asks for what arrived in another currency instead of working it out", async () => {
        const w = await world();
        await send(w, "m1", { ...outgoing, toSelf: true });
        const { id } = await question(w);
        const answer = { fromAccountId: "chase", kind: "move", toAccountId: "banesco" } as const;

        await expect(reply(w, id, answer)).resolves.toStrictEqual({ kind: "needsAmount" });
        await reply(w, id, { ...answer, amount: 61_500 });

        const [move] = await transfers(w);
        expect(move).toMatchObject({
            exchangeRate: 246,
            exchangeRateType: "custom",
            fromAmount: 250,
            toAmount: 61_500,
            toCurrency: "VES",
        });
    });

    it("shows what the email said to its owner only", async () => {
        const w = await world();
        await send(w, "m1", card({ reference: "778812" }));
        const stranger = authenticatedAs(w.t, await seedAuthUser(w.t));

        await expect(w.asUser.query(api.emailFiling.sources, {})).resolves.toMatchObject([
            { bank: "Chase", card: true, reference: "778812", trust: "verified" },
        ]);
        await expect(stranger.query(api.emailFiling.sources, {})).resolves.toStrictEqual([]);
        await expect(w.t.query(api.emailFiling.sources, {})).resolves.toStrictEqual([]);
    });

    it("refuses another person's question", async () => {
        const w = await world();
        await send(w, "m1", { ...outgoing, toSelf: true });
        const { id } = await question(w);
        const stranger = authenticatedAs(w.t, await seedAuthUser(w.t));

        await expect(
            stranger.mutation(api.emailFiling.answerMove, { answer: { kind: "notMove" }, id })
        ).resolves.toStrictEqual({ kind: "changed" });
        await expect(questions(w)).resolves.toHaveLength(1);
    });
});

const toBelo = wire({
    counterparty: "belo",
    fee: 4,
    from: { bank: "Payoneer", digits: null },
    money: { amount: 300, currency: "USD" },
    to: { bank: "belo", digits: null },
});
const fromPayoneer = wire({
    counterparty: "Payoneer",
    from: { bank: "Payoneer", digits: null },
    kind: "in",
    money: { amount: 295.5, currency: "USDC" },
    to: { bank: "belo", digits: null },
});
const withdrawal = wire({
    from: { bank: "belo", digits: null },
    kind: "exchange",
    money: null,
    received: { amount: 48_210.75, currency: "VES" },
    to: null,
});
const landed = wire({
    channel: "mobilePayment",
    from: null,
    kind: "in",
    money: { amount: 48_210.75, currency: "VES" },
    to: { bank: "Banesco", digits: "4821" },
});

describe("Payoneer to belo to bolívares", () => {
    it.each([
        ["in order", false],
        ["in reverse", true],
    ])("joins the first two emails with the real amounts, %s", async (_name, reversed) => {
        const w = await world();
        const pair = [
            { bank: "Payoneer", key: "m1", read: toBelo, sentAt: NOW - 3 * HOUR },
            { bank: "belo", key: "m2", read: fromPayoneer, sentAt: NOW - HOUR },
        ];
        for (const { bank, key, read, sentAt } of reversed ? pair.toReversed() : pair) {
            await send(w, key, read, { bank, sentAt });
        }

        const [move] = await transfers(w);
        expect(move).toMatchObject({
            exchangeRate: 295.5 / 304,
            exchangeRateType: "custom",
            fromAccountId: "payoneer",
            fromAmount: 304,
            toAccountId: "belo",
            toAmount: 295.5,
            toCurrency: "USDC",
        });
        expect(move?.note).toContain("Fee: 4.00 USD");
        await expect(books(w)).resolves.toStrictEqual({
            balance: { belo: 295.5, payoneer: -304 },
            income: 0,
            spent: 0,
        });
    });

    it.each([
        ["more than a small cut is missing", { money: { amount: 280, currency: "USDC" } }],
        ["more arrived than was sent", { money: { amount: 300.5, currency: "USDC" } }],
        ["belo does not name Payoneer", { counterparty: "Someone", from: null }],
    ])("does not join them when %s", async (_name, change) => {
        const w = await world();
        await send(w, "m1", toBelo, { bank: "Payoneer", sentAt: NOW - 3 * HOUR });

        await send(w, "m2", { ...fromPayoneer, ...change }, { bank: "belo" });

        await expect(transfers(w)).resolves.toHaveLength(0);
    });

    it("holds a withdrawal with no dollar amount out of the ledger and asks", async () => {
        const w = await world();

        await expect(send(w, "m3", withdrawal, { bank: "belo" })).resolves.toStrictEqual({ kind: "held" });

        await expect(rows(w)).resolves.toHaveLength(0);
        await expect(transfers(w)).resolves.toHaveLength(0);
        await expect(question(w)).resolves.toMatchObject({
            arrived: false,
            entryId: null,
            from: { accountId: "belo", amount: null },
            incoming: false,
            to: { accountId: null, amount: 48_210.75, currency: "VES" },
        });
    });

    it.each([
        ["after the withdrawal", false],
        ["before the withdrawal", true],
    ])("does not count the bolívares as income when their email comes %s", async (_name, reversed) => {
        const w = await world();
        const pair = [
            { bank: "belo", key: "m3", read: withdrawal, sentAt: NOW - 4 * DAY },
            { bank: "Banesco", key: "m4", read: landed, sentAt: NOW - (reversed ? 4 * DAY - HOUR : HOUR) },
        ];
        for (const { bank, key, read, sentAt } of reversed ? pair.toReversed() : pair) {
            await expect(send(w, key, read, { bank, sentAt })).resolves.toMatchObject({
                kind: key === (reversed ? "m4" : "m3") && reversed ? "filed" : "held",
            });
        }
        await expect(books(w)).resolves.toMatchObject({ income: 0 });

        const open = await question(w);
        expect(open).toMatchObject({ arrived: true, to: { accountId: "banesco", amount: 48_210.75 } });
        const answer = { fromAccountId: "belo", kind: "move", toAccountId: "banesco" } as const;
        await expect(reply(w, open.id, answer)).resolves.toStrictEqual({ kind: "needsAmount" });
        await expect(reply(w, open.id, { ...answer, amount: 201.33 })).resolves.toStrictEqual({ kind: "done" });

        await expect(books(w)).resolves.toStrictEqual({
            balance: { banesco: 48_210.75, belo: -201.33 },
            income: 0,
            spent: 0,
        });
    });

    it("files the late bank email into a withdrawal the user already answered", async () => {
        const w = await world();
        await send(w, "m3", withdrawal, { bank: "belo", sentAt: NOW - 3 * DAY });
        const { id } = await question(w);
        await reply(w, id, { amount: 201.33, fromAccountId: "belo", kind: "move", toAccountId: "banesco" });

        await expect(send(w, "m4", landed, { bank: "Banesco" })).resolves.toMatchObject({ kind: "linked" });

        await expect(books(w)).resolves.toMatchObject({ balance: { banesco: 48_210.75 }, income: 0 });
    });

    it("gives the income back when the withdrawal paid someone else", async () => {
        const w = await world();
        await send(w, "m3", withdrawal, { bank: "belo", sentAt: NOW - 2 * DAY });
        await send(w, "m4", landed, { bank: "Banesco" });
        const { id } = await question(w);

        await expect(reply(w, id, { kind: "notMove" })).resolves.toStrictEqual({ kind: "needsAmount" });
        await reply(w, id, { amount: 201.33, kind: "notMove" });

        await expect(books(w)).resolves.toStrictEqual({
            balance: { banesco: 48_210.75, belo: -201.33 },
            income: 48_210.75,
            spent: 201.33,
        });
        await expect(w.t.run((ctx) => ctx.db.query("convertedPayments").collect())).resolves.toHaveLength(0);
    });

    it("does not bring back income the user deleted while the question was open", async () => {
        const w = await world();
        await send(w, "m3", withdrawal, { bank: "belo", sentAt: NOW - 2 * DAY });
        await send(w, "m4", landed, { bank: "Banesco" });
        const parked = (await rows(w)).find((row) => row.income);
        await edit(w, parked?.localId ?? "", { transferId: null });
        const { id } = await question(w);

        await reply(w, id, { amount: 201.33, kind: "notMove" });

        await expect(books(w)).resolves.toMatchObject({ income: 0 });
    });

    it("leaves other bolívares alone when the amount differs by a cent", async () => {
        const w = await world();
        await send(w, "m3", withdrawal, { bank: "belo", sentAt: NOW - DAY });

        await expect(
            send(w, "m4", { ...landed, money: { amount: 48_210.74, currency: "VES" } }, { bank: "Banesco" })
        ).resolves.toMatchObject({ kind: "filed" });
    });

    it("stores an exchange with both amounts and accounts as one transfer at their own rate", async () => {
        const w = await world();

        await send(
            w,
            "m3",
            {
                ...withdrawal,
                money: { amount: 200, currency: "USDC" },
                to: { bank: "Banesco", digits: "4821" },
            },
            { bank: "belo" }
        );
        await expect(send(w, "m4", landed, { bank: "Banesco" })).resolves.toMatchObject({ kind: "linked" });

        const [move] = await transfers(w);
        expect(move).toMatchObject({ exchangeRate: 48_210.75 / 200, exchangeRateType: "custom" });
        await expect(books(w)).resolves.toStrictEqual({
            balance: { banesco: 48_210.75, belo: -200 },
            income: 0,
            spent: 0,
        });
    });
});

describe("a reversal", () => {
    const refund = card({ kind: "reversal" });

    it("undoes the entry it names", async () => {
        const w = await world();
        await send(w, "m1", card({ reference: "778812" }), { sentAt: NOW - 2 * DAY });
        await send(w, "m2", card({ reference: "778813" }), { sentAt: NOW - 2 * DAY });

        await expect(send(w, "m3", { ...refund, reference: "778812" })).resolves.toStrictEqual({ kind: "undone" });
        await expect(send(w, "m4", { ...refund, reference: "778812" })).resolves.toStrictEqual({ kind: "done" });

        await expect(only(w)).resolves.toMatchObject({ amount: 18.4 });
    });

    it("does not undo another bank's purchase that has the same reference", async () => {
        const w = await world();
        await send(w, "m1", card({ reference: "778812" }), { sentAt: NOW - 5 * DAY });

        const other = { ...refund, from: { bank: "Wise", digits: "6640" }, reference: "778812" };
        await expect(send(w, "m2", other, { bank: "Wise" })).resolves.toStrictEqual({
            kind: "skipped",
            reason: "noMatch",
        });
    });

    it("leaves an entry the user edited, and says so", async () => {
        const w = await world();
        await send(w, "m1", card({ reference: "778812" }));
        await edit(w, (await only(w)).localId, { note: "Breakfast" });

        await expect(send(w, "m2", { ...refund, reference: "778812" })).resolves.toStrictEqual({
            kind: "skipped",
            reason: "edited",
        });
        await expect(live(w)).resolves.toHaveLength(1);
    });

    it("undoes neither of two purchases it could mean", async () => {
        const w = await world();
        await send(w, "m1", card({ localTime: "2027-01-05T08:00" }), { sentAt: NOW - 3 * HOUR });
        await send(w, "m2", card({ localTime: "2027-01-05T09:00" }), { sentAt: NOW - 2 * HOUR });

        await expect(send(w, "m3", refund)).resolves.toStrictEqual({ kind: "skipped", reason: "ambiguous" });
        await expect(live(w)).resolves.toHaveLength(2);
    });

    it("takes back a transfer one email made, with its fee", async () => {
        const w = await world();
        const both = { ...outgoing, fee: 3, reference: "990011", to: { bank: "Wise", digits: "6640" } };
        await send(w, "m1", both);

        await expect(send(w, "m2", { ...both, kind: "reversal" })).resolves.toStrictEqual({ kind: "undone" });

        await expect(books(w)).resolves.toStrictEqual({ balance: {}, income: 0, spent: 0 });
    });
});

describe("an email whose sender could not be checked", () => {
    const mail = { trust: "unverified" } as const;

    it("files an entry but never a transfer, from either side of the pair", async () => {
        const w = await world();
        await send(w, "m1", outgoing);

        await expect(send(w, "m2", incoming, { ...mail, bank: "Wise" })).resolves.toMatchObject({ kind: "filed" });
        await expect(transfers(w)).resolves.toHaveLength(0);

        const other = await world();
        await send(other, "m1", outgoing, mail);
        await expect(send(other, "m2", incoming, { bank: "Wise" })).resolves.toMatchObject({ kind: "filed" });
        await send(other, "m3", { ...outgoing, reference: "5151", to: { bank: "Wise", digits: "6640" } }, mail);
        await expect(transfers(other)).resolves.toHaveLength(0);
    });

    it("cannot park money that already landed", async () => {
        const w = await world();
        await send(w, "m4", landed, { bank: "Banesco" });

        await send(w, "m3", withdrawal, { ...mail, bank: "belo" });

        await expect(books(w)).resolves.toMatchObject({ income: 48_210.75 });
    });

    it("cannot reverse an entry", async () => {
        const w = await world();
        await send(w, "m1", card({ reference: "778812" }));

        await expect(send(w, "m2", card({ kind: "reversal", reference: "778812" }), mail)).resolves.toStrictEqual({
            kind: "skipped",
            reason: "unverified",
        });
        await expect(live(w)).resolves.toHaveLength(1);
    });

    it("links to an entry without touching it", async () => {
        const w = await world();
        await insertRow(w, "existing", { accountId: null, unreviewed: true });
        const before = await only(w);

        await expect(send(w, "m1", card(), mail)).resolves.toMatchObject({ entryId: "existing", kind: "linked" });

        await expect(only(w)).resolves.toStrictEqual(before);
    });

    it("may join once the signed copy of it arrives", async () => {
        const w = await world();
        const read = { ...outgoing, reference: "778812" };
        await send(w, "by-hand", read, mail);
        await send(w, "m2", incoming, { bank: "Wise" });
        await expect(transfers(w)).resolves.toHaveLength(0);

        await expect(send(w, "auto", read)).resolves.toStrictEqual({ kind: "done" });

        await expect(books(w)).resolves.toStrictEqual({ balance: { chase: -250, wise: 250 }, income: 0, spent: 0 });
        await expect(questions(w)).resolves.toStrictEqual([]);
    });
});

describe("an email that files nothing", () => {
    it.each([
        ["a declined payment", card({ kind: "declined" }), "declined"],
        ["a statement", card({ kind: "other" }), "notMovement"],
        ["no amount", card({ money: null }), "noAmount"],
        ["a currency the ledger cannot hold", card({ money: { amount: 5, currency: "XXX" } }), "noAmount"],
    ])("is skipped: %s", async (_name, read, reason) => {
        const w = await world();

        await expect(send(w, "m1", read)).resolves.toStrictEqual({ kind: "skipped", reason });

        await expect(rows(w)).resolves.toHaveLength(0);
        await expect(records(w)).resolves.toHaveLength(0);
    });

    it("is refused while the account is being deleted", async () => {
        const w = await world();
        await w.t.run((ctx) => ctx.db.insert("accountDeletionJobs", accountDeletionJob(w.userId)));

        await expect(send(w, "m1", card())).resolves.toStrictEqual({ kind: "skipped", reason: "deleting" });
    });

    it("can be sent again once the ledger has synced", async () => {
        const w = await world();
        const categories = await w.t.run((ctx) => ctx.db.query("categories").collect());
        await w.t.run(async (ctx) => {
            for (const { _id } of categories) {
                await ctx.db.delete(_id);
            }
        });
        await expect(send(w, "m1", card())).resolves.toStrictEqual({ kind: "skipped", reason: "noLedger" });

        await w.t.run(async (ctx) => {
            for (const { _creationTime, _id, ...category } of categories) {
                await ctx.db.insert("categories", category);
            }
        });
        await expect(send(w, "m1", card())).resolves.toMatchObject({ kind: "filed" });
    });
});

describe("email records", () => {
    it("keep names, phones and identity numbers out", async () => {
        const w = await world();

        await send(
            w,
            "m1",
            wire({ concept: "Lunch V-12.345.678", counterparty: "Ana Prueba 0412-5550100", reference: "778812" })
        );

        const stored = JSON.stringify(await records(w));
        expect(stored).not.toMatch(/Ana|Lunch|5550100|345/u);
        await expect(only(w)).resolves.toMatchObject({ details: "Lunch", note: "Ana Prueba" });
        const id = await Effect.runPromise(keyedLocalId(w.userId, "email:m1"));
        expect((await only(w)).localId).toBe(`email-${id}`);
    });
});
