import { RECURRING_TYPE } from "@outlayr/money/recurrence";
import { describe, expect, it } from "vite-plus/test";

import { withAutologEntry } from "@/domain/autolog-cap";
import type { AutologUsage, PendingWriteLedgerEntry } from "@/domain/meta-values";
import { FREE_FILLED_PER_MONTH } from "@/domain/pro-limits";
import { WALLET_DEDUPE_WINDOW_MS } from "@/lib/queue-file";
import type { PendingWrite } from "@/lib/queue-file";

import { decidePendingWrite, matchInstallmentPlan, readNotification } from "./pending-write-decision";
import type { OpenPlan, FiledRow, PendingWriteFacts, SubscriptionRow } from "./pending-write-decision";

const NOW = new Date("2026-03-04T09:00:00Z").getTime();
const HOUR = 60 * 60 * 1000;
const PURCHASE = "wallet:expense:blue bottle:640";

function walletWrite(id: string, overrides: Partial<PendingWrite> = {}): PendingWrite {
    return {
        amount: 6.4,
        amountText: "$6.40",
        category: null,
        date: NOW,
        dedupeKey: PURCHASE,
        id,
        income: false,
        note: "Blue Bottle",
        ...overrides,
    };
}

function push(id: string, text: string, overrides: Partial<PendingWrite> = {}): PendingWrite {
    const queued = walletWrite(id, {
        amount: 0,
        amountText: null,
        dedupeKey: `notification:expense:${id}`,
        note: "",
        text,
        ...overrides,
    });
    const read = readNotification(queued, undefined);
    if (!read) {
        throw new Error(`The push "${text}" names no amount`);
    }
    return read;
}

const BUS_FARE = "notification:expense:a charge of 1.86 usd (transportes rober s a)";

function busFare(id: string, hoursLater: number, card = "Payoneer"): PendingWrite {
    return push(
        id,
        "USD card charge\nA charge of 1.86 USD was made to your Payoneer USD card XXXX-3111 (TRANSPORTES ROBER S A)",
        { card, date: NOW + hoursLater * HOUR, dedupeKey: BUS_FARE }
    );
}

function facts(overrides: Partial<PendingWriteFacts> = {}): PendingWriteFacts {
    return {
        access: "open",
        banks: [],
        cards: [],
        category: { fallback: "cat-expense", known: null, lookups: true },
        deviceCurrency: null,
        filed: [],
        ledger: [],
        ledgerCurrency: "USD",
        loans: [],
        subscriptions: [],
        usage: {},
        ...overrides,
    };
}

function filedAs(id: string, txId: string, overrides: Partial<PendingWriteLedgerEntry> = {}): PendingWriteLedgerEntry {
    return { at: NOW, date: NOW, id, key: PURCHASE, txId, ...overrides };
}

function row(id: string, overrides: Partial<FiledRow> = {}): FiledRow {
    return {
        accountId: null,
        amount: 6.4,
        currency: "USD",
        date: new Date(NOW),
        id,
        income: false,
        note: "Blue Bottle",
        recurringType: 0,
        unreviewed: true,
        ...overrides,
    };
}

function netflix(overrides: Partial<SubscriptionRow> = {}): SubscriptionRow {
    return {
        accountId: null,
        amount: 9.99,
        currency: "USD",
        date: new Date(NOW),
        id: "sub-netflix",
        note: "Netflix",
        recurringAnchorDay: null,
        recurringCoefficient: 1,
        recurringEndDate: null,
        recurringType: RECURRING_TYPE.daily,
        ...overrides,
    };
}

const CHASE = { currency: "MXN", id: "acc-chase", name: "Chase Sapphire" };
const N26 = { currency: "EUR", id: "acc-n26", name: "N26" };
const PLATA = { currency: "MXN", id: "acc-plata", name: "Plata Card" };
const inEachCurrency = (bank: string, currencies: readonly string[]) =>
    currencies.map((currency) => ({
        currency,
        id: `acc-${bank.toLowerCase().replaceAll(" ", "-")}-${currency.toLowerCase()}`,
        name: `${bank} ${currency}`,
    }));
const RAKUTEN = inEachCurrency("Rakuten", ["JPY", "USD"]);

describe("an autopay installment", () => {
    const loan = { amount: 6.4, currency: "USD", due: new Date(NOW), fromAccountId: "bank", loanId: "loan" };
    const due = facts({ loans: [loan] });

    it("leaves an equal-price subscription open until its own charge arrives", () => {
        const subscriptions = [netflix({ amount: loan.amount })];
        const write = walletWrite("debit");
        expect(decidePendingWrite(write, { ...due, subscriptions })).toMatchObject({
            fromAccountId: "bank",
            kind: "loan",
            loanId: "loan",
        });
        expect(decidePendingWrite(write, facts({ subscriptions })).kind).toBe("settle");
    });

    it.each([
        ["a shortcut", walletWrite("manual", { dedupeKey: null })],
        ["a refund", push("refund", "Refund of $6.40 from Blue Bottle")],
        ["another currency", walletWrite("eur", { currency: "EUR" })],
        ["another cent", walletWrite("price", { amount: 6.41 })],
        ["too early", walletWrite("early", { date: NOW - 96 * HOUR - 1 })],
        ["too late", walletWrite("late", { date: NOW + 96 * HOUR + 1 })],
    ])("files %s normally", (_case, write) => {
        expect(decidePendingWrite(write, due).kind).toBe("file");
    });

    it.each([
        ["a reversal", push("reversal", "Reversal of $6.40 from Blue Bottle")],
        ["a voided debit", push("void", "Your USD 6.40 transaction at Blue Bottle was reversed")],
    ])("never pays the loan on %s", (_case, write) => {
        expect(decidePendingWrite(write, due).kind).toBe("drop");
    });

    it("compares the final yen at the inclusive edge of the window", () => {
        const yen = facts({ loans: [{ ...loan, amount: 640, currency: "JPY" }] });
        const write = walletWrite("yen", { amount: 639.99, currency: "JPY", date: NOW - 96 * HOUR });
        expect(decidePendingWrite(write, yen).kind).toBe("loan");
        expect(decidePendingWrite({ ...write, amount: 639 }, yen).kind).toBe("file");
    });
});

describe("a purchase the ledger already holds", () => {
    const authorized = facts({ filed: [row("tx-auth")], ledger: [filedAs("auth", "tx-auth")] });

    it.each([
        ["inside the window", WALLET_DEDUPE_WINDOW_MS - 1, PURCHASE, "duplicate"],
        ["past the window", WALLET_DEDUPE_WINDOW_MS + 1, PURCHASE, "file"],
        ["under another purchase key", 0, "wallet:id:txn-99", "file"],
    ])("decides a second run %s", (_case, later, dedupeKey, kind) => {
        const decision = decidePendingWrite(walletWrite("settle", { date: NOW + later, dedupeKey }), authorized);

        expect(decision.kind).toBe(kind);
    });

    it("points a second run of the purchase at the row the first one made", () => {
        expect(decidePendingWrite(walletWrite("settle"), authorized)).toStrictEqual({
            kind: "duplicate",
            relink: true,
            txId: "tx-auth",
        });
    });

    it("skips a replayed write by its enqueue id, however far its key has aged", () => {
        const drainedLate = filedAs("replayed", "tx-auth", { at: NOW + WALLET_DEDUPE_WINDOW_MS * 3, date: undefined });

        expect(decidePendingWrite(walletWrite("replayed"), { ...authorized, ledger: [drainedLate] })).toStrictEqual({
            kind: "duplicate",
            relink: false,
            txId: "tx-auth",
        });
    });
});

describe("a bank that pushes again when a charge settles", () => {
    const ride = (id: string, hoursLater: number, txId: string, key: string | null = BUS_FARE) =>
        filedAs(id, txId, { date: NOW + hoursLater * HOUR, key, source: "notification:payoneer" });
    const rows = [row("tx-1"), row("tx-2")];

    it.each([
        ["folds the settle push into its authorize push", [ride("ride-1", 0, "tx-1")], 20, "tx-1"],
        [
            "pairs the first settle with the first of two rides",
            [ride("ride-1", 0, "tx-1"), ride("ride-2", 10, "tx-2")],
            24,
            "tx-1",
        ],
        [
            "pairs the second settle with the ride still unsettled",
            [ride("ride-1", 0, "tx-1"), ride("ride-2", 10, "tx-2"), ride("settle-1", 24, "tx-1", null)],
            34,
            "tx-2",
        ],
    ])("%s", (_case, ledger, hoursLater, txId) => {
        const decision = decidePendingWrite(busFare("settle", hoursLater), facts({ filed: rows, ledger }));

        expect(decision).toStrictEqual({ kind: "duplicate", relink: true, txId });
    });

    it("files a third fare once both rides have settled", () => {
        const ledger = [
            ride("ride-1", 0, "tx-1"),
            ride("ride-2", 10, "tx-2"),
            ride("settle-1", 24, "tx-1", null),
            ride("settle-2", 34, "tx-2", null),
        ];

        expect(decidePendingWrite(busFare("ride-3", 40), facts({ filed: rows, ledger })).kind).toBe("file");
    });

    it("does not bring back an authorized charge the user deleted", () => {
        const decision = decidePendingWrite(busFare("settle", 20), facts({ ledger: [ride("auth", 0, "tx-1")] }));

        expect(decision.kind).toBe("duplicate");
    });

    it("keeps a repeated push from another bank as its own purchase", () => {
        const ledger = [ride("first", 0, "tx-1")];

        expect(decidePendingWrite(busFare("again", 20, "Revolut"), facts({ filed: rows, ledger })).kind).toBe("file");
    });
});

describe("a bank push for a Wallet tap", () => {
    const tap = filedAs("tap", "tx-tap", { source: "wallet:visa" });
    const tapped = facts({ filed: [row("tx-tap")], ledger: [tap] });
    const fromPayoneer = { card: "Payoneer" };

    it("merges into the tap's row when the amount matches in its currency", () => {
        const decision = decidePendingWrite(push("first", "You paid $6.40 at Blue Bottle", fromPayoneer), tapped);

        expect(decision).toMatchObject({ attach: null, kind: "merge", txId: "tx-tap" });
    });

    it("stays its own purchase when the amount differs in the tap's currency", () => {
        const decision = decidePendingWrite(push("other", "You paid $50.00 at Blue Bottle", fromPayoneer), tapped);

        expect(decision.kind).toBe("file");
    });

    it("stays its own purchase once the same app already fed the tap's row", () => {
        const fed = filedAs("first", "tx-tap", { key: "notification:expense:first", source: "notification:payoneer" });
        const decision = decidePendingWrite(push("second", "You paid $6.40 at Blue Bottle", fromPayoneer), {
            ...tapped,
            ledger: [tap, fed],
        });

        expect(decision.kind).toBe("file");
    });
});

describe("a bank push for a charge its email already filed", () => {
    const banks = [
        { currency: "USD", id: "acc-payoneer", name: "Payoneer" },
        { currency: "USD", id: "acc-chase", name: "Chase" },
    ];
    const paid = (id: string) => push(id, "You paid $6.40 at Blue Bottle", { card: "Payoneer" });
    const beside = (filed: FiledRow, known = banks) =>
        decidePendingWrite(paid("push"), facts({ banks: known, filed: [filed] }));

    it("merges into the emailed entry once, even after the user reviewed it on another phone", () => {
        const emailed = row("email-1", { unreviewed: false });
        expect(beside(emailed)).toMatchObject({ kind: "merge", txId: "email-1" });

        const fed = filedAs("first", "email-1", { source: "notification:payoneer" });
        const second = decidePendingWrite(paid("second"), facts({ filed: [emailed], ledger: [fed] }));
        expect(second.kind).toBe("file");
    });

    it("takes the account as proof when the email named no merchant", () => {
        expect(beside(row("email-1", { accountId: "acc-payoneer", note: "" })).kind).toBe("merge");
    });

    it.each([
        ["one another phone logged", row("tx-synced")],
        ["another merchant at the same price", row("email-1", { accountId: "acc-payoneer", note: "Corner Deli" })],
        ["the same merchant from another account", row("email-1", { accountId: "acc-chase" })],
        ["the same merchant in another currency", row("email-1", { amount: 5.9, currency: "EUR" })],
        ["no merchant and no account", row("email-1", { note: "" })],
    ])("stays its own purchase beside %s", (_, filed) => {
        expect(beside(filed).kind).toBe("file");
    });
});

describe("a push that reverses an earlier charge", () => {
    const MINUTE = 60 * 1000;
    const DAY = 24 * HOUR;
    const reversalText = "Your USD 1.00 transaction at AMAZON was reversed";
    const reversal = (id: string, overrides: Partial<PendingWrite> = {}) =>
        push(id, reversalText, { card: "Payoneer", ...overrides });
    const charged = (txId: string, date = NOW - 3 * MINUTE) =>
        row(txId, { amount: 1, currency: "USD", date: new Date(date), income: false, note: "AMAZON" });
    const entry = (id: string, txId: string, source = "notification:payoneer") =>
        filedAs(id, txId, { date: NOW, source });

    it("reverses the matching expense from the same source", () => {
        const decision = decidePendingWrite(reversal("reversal"), {
            ...facts(),
            filed: [charged("tx-amazon")],
            ledger: [entry("purchase", "tx-amazon")],
        });

        expect(decision).toMatchObject({ kind: "reverse", txId: "tx-amazon" });
    });

    it.each(["Reversal of $1.50 at AMAZON", "Reversal of a charge of USD 1.50 at AMAZON"])(
        "drops a reversal whose amount does not match: %s",
        (text) => {
            const decision = decidePendingWrite(push("reversal", text, { card: "Payoneer" }), {
                ...facts(),
                filed: [charged("tx-amazon")],
                ledger: [entry("purchase", "tx-amazon")],
            });

            expect(decision).toStrictEqual({ kind: "drop" });
        }
    );

    it("drops a reversal four days after the charge", () => {
        const decision = decidePendingWrite(reversal("reversal", { date: NOW + 4 * DAY }), {
            ...facts(),
            filed: [charged("tx-amazon", NOW)],
            ledger: [entry("purchase", "tx-amazon")],
        });

        expect(decision).toStrictEqual({ kind: "drop" });
    });

    it("drops a reversal from another source whose account differs", () => {
        const decision = decidePendingWrite(reversal("reversal", { card: "Chase" }), {
            ...facts({ banks: [{ currency: "USD", id: "acc-chase", name: "Chase" }] }),
            filed: [
                row("tx-amazon", {
                    accountId: "acc-payoneer",
                    amount: 1,
                    note: "AMAZON",
                    date: new Date(NOW - 3 * MINUTE),
                }),
            ],
            ledger: [entry("purchase", "tx-amazon", "notification:payoneer")],
        });

        expect(decision).toStrictEqual({ kind: "drop" });
    });

    const bank = { currency: "USD", id: "acc-payoneer", name: "Payoneer" };
    const linked = facts({
        banks: [bank],
        cards: [{ accountId: bank.id, lastAt: NOW, text: bank.name }],
        filed: [{ ...charged("tx"), accountId: bank.id }],
        ledger: [entry("purchase", "tx")],
    });

    it.each(["notification", "wallet"])("does not treat two empty %s labels as a shared source", (kind) => {
        const write = reversal("reverse", { card: " ", dedupeKey: `${kind}:expense:reverse` });
        expect(
            decidePendingWrite(
                write,
                facts({
                    filed: [charged("tx")],
                    ledger: [entry("purchase", "tx", `${kind}:`)],
                })
            ).kind
        ).toBe("drop");
    });

    it("rejects a conflicting account even when the source matches", () => {
        expect(
            decidePendingWrite(reversal("reverse"), {
                ...linked,
                filed: [{ ...charged("tx"), accountId: "another" }],
            }).kind
        ).toBe("drop");
    });

    it("rejects a conflicting source on another write merged into the charge", () => {
        expect(
            decidePendingWrite(reversal("reverse"), {
                ...linked,
                ledger: [...linked.ledger, entry("tap", "tx", "wallet:visa")],
            }).kind
        ).toBe("drop");
    });

    it("requires a recorded source on both sides even with a matching account", () => {
        const noSource = reversal("reverse", { dedupeKey: null });
        expect(decidePendingWrite(noSource, linked).kind).toBe("drop");
        expect(
            decidePendingWrite(reversal("reverse"), {
                ...linked,
                ledger: [filedAs("purchase", "tx")],
            }).kind
        ).toBe("drop");
    });

    it("does not delete a bus ticket for an unnamed card void", () => {
        const write = push("reverse", "Transaction voided: USD 1.00", { card: bank.name });
        expect(
            decidePendingWrite(write, {
                ...linked,
                filed: [{ ...charged("tx"), note: "TRANSPORTES ROBER S A" }],
            }).kind
        ).toBe("drop");
    });

    it.each([
        ["AMAZON", "", "drop"],
        ["SHELL", "SEASHELLS", "drop"],
        ["BP", "BP", "drop"],
        ["CAFE SOL", "Café-Sol", "reverse"],
    ])("compares matchable merchant keys for %s and %s", (merchant, note, expected) => {
        const write = push("reverse", `Transaction reverted: USD 1.00 at ${merchant}`, { card: bank.name });
        expect(decidePendingWrite(write, { ...linked, filed: [{ ...charged("tx"), note }] }).kind).toBe(expected);
    });

    it("matches the same merchant before the amount on an approval and its cancellation", () => {
        const approved = push("buy", "Tu compra en AMAZON por USD 1.00 fue aprobada", { card: bank.name });
        const cancelled = push("reverse", "Tu compra en AMAZON por USD 1.00 fue cancelada", { card: bank.name });
        expect(approved.note).toBe("AMAZON");
        expect(
            decidePendingWrite(cancelled, { ...linked, filed: [{ ...charged("tx"), note: approved.note }] }).kind
        ).toBe("reverse");
    });

    it("protects a reviewed autolog expense", () => {
        expect(
            decidePendingWrite(reversal("reverse"), {
                ...linked,
                filed: [{ ...charged("tx"), unreviewed: false }],
            }).kind
        ).toBe("drop");
    });

    it("requires a resolved currency on both sides", () => {
        const write = reversal("reverse");
        const unlinked = facts({ filed: [charged("tx")], ledger: linked.ledger });
        expect(decidePendingWrite({ ...write, amountText: "1.00" }, unlinked).kind).toBe("drop");
        expect(decidePendingWrite(write, { ...unlinked, filed: [{ ...charged("tx"), currency: null }] }).kind).toBe(
            "drop"
        );
    });

    it.each([
        ["$1.00", "drop"],
        ["USD 1.00", "drop"],
        ["€1.00", "reverse"],
    ])("requires the printed currency to match a euro expense: %s", (token, expected) => {
        const write = push("reverse", `Your ${token} transaction at AMAZON was reversed`, { card: bank.name });
        expect(
            decidePendingWrite(write, {
                ...linked,
                banks: [{ ...bank, currency: "EUR" }],
                deviceCurrency: "EUR",
                filed: [{ ...charged("tx"), currency: "EUR" }],
            }).kind
        ).toBe(expected);
    });

    it("lets a bare dollar sign reverse a dollar charge from the same app, never a euro one", () => {
        const write = push("reverse", "Reversal of $1.00 at AMAZON", { card: bank.name });
        expect(decidePendingWrite(write, linked).kind).toBe("reverse");
        expect(decidePendingWrite(write, { ...linked, filed: [{ ...charged("tx"), currency: "EUR" }] }).kind).toBe(
            "drop"
        );
    });

    it.each([
        ["KWD", 1.001, "drop"],
        ["JPY", 1.1, "reverse"],
    ] as const)("compares %s charges at their minor units", (currency, amount, expected) => {
        expect(
            decidePendingWrite(push("reverse", reversalText.replace("USD", currency), { card: bank.name }), {
                ...linked,
                filed: [{ ...charged("tx"), amount, currency }],
            }).kind
        ).toBe(expected);
    });

    it("never reverses a subscription's own row, which would end the subscription", () => {
        const decision = decidePendingWrite(reversal("reversal"), {
            ...facts(),
            filed: [{ ...charged("tx-amazon"), recurringType: RECURRING_TYPE.monthly }],
            ledger: [entry("purchase", "tx-amazon")],
        });

        expect(decision).toStrictEqual({ kind: "drop" });
    });

    it.each([{ unreviewed: false }, { recurringType: RECURRING_TYPE.monthly }, { income: true }])(
        "counts an ineligible twin before choosing an expense: %o",
        (ineligible) => {
            expect(
                decidePendingWrite(reversal("reverse"), {
                    ...linked,
                    filed: [charged("tx"), { ...charged("other"), ...ineligible }],
                    ledger: [...linked.ledger, entry("another", "other")],
                }).kind
            ).toBe("drop");
        }
    );

    it("drops a reversal when two charges fit even if one is nearer", () => {
        const older = new Date(NOW - 3 * HOUR);
        const recent = new Date(NOW - 3 * MINUTE);
        const decision = decidePendingWrite(reversal("reversal"), {
            ...facts(),
            filed: [charged("tx-old", older.getTime()), charged("tx-new", recent.getTime())],
            ledger: [entry("old", "tx-old"), entry("new", "tx-new")],
        });

        expect(decision).toStrictEqual({ kind: "drop" });
    });

    it("decides a replay of an applied reversal as a duplicate even though its row is gone", () => {
        const write = reversal("reversal");
        const decision = decidePendingWrite(write, {
            ...facts(),
            ledger: [
                entry("purchase", "tx-amazon"),
                {
                    at: NOW,
                    date: write.date,
                    id: write.id,
                    key: write.dedupeKey?.trim() ?? null,
                    reversal: true,
                    source: "notification:payoneer",
                    txId: "tx-amazon",
                },
            ],
        });

        expect(decision).toStrictEqual({ kind: "duplicate", relink: false, txId: "tx-amazon" });
    });
});

describe("a push for a subscription's charge", () => {
    it.each([
        ["the same price", "9.99", "settle"],
        ["a raise inside the band", "12.99", "settle"],
        ["a one-off far above the price", "120.00", "file"],
        ["a charge under half the price", "4.00", "file"],
    ])("decides %s", (_case, amount, kind) => {
        const decision = decidePendingWrite(
            push("charge", `Paid $${amount} to Netflix`),
            facts({ subscriptions: [netflix()] })
        );

        expect(decision.kind).toBe(kind);
    });

    it("settles the chain's next charge before the sweep has written it", () => {
        const lastMonth = netflix({ date: new Date("2026-02-04T09:00:00Z"), recurringType: RECURRING_TYPE.monthly });

        expect(
            decidePendingWrite(push("march", "Paid $9.99 to Netflix"), facts({ subscriptions: [lastMonth] }))
        ).toMatchObject({ kind: "land", otherwise: { kind: "file" }, parentId: "sub-netflix" });
    });
});

describe("the free autolog cap", () => {
    const fullMonth = () => {
        let usage: AutologUsage = {};
        for (let entry = 0; entry < FREE_FILLED_PER_MONTH; entry += 1) {
            usage = withAutologEntry(usage, NOW, "applied");
        }
        return usage;
    };
    const capped = facts({ access: "free", usage: fullMonth() });
    const lastMonth = netflix({ date: new Date("2026-02-04T09:00:00Z"), recurringType: RECURRING_TYPE.monthly });

    it.each([
        ["holds a purchase that would be a new entry", walletWrite("w1"), capped, "hold"],
        [
            "skips a purchase already filed without holding it",
            walletWrite("settle"),
            { ...capped, filed: [row("tx-auth")], ledger: [filedAs("auth", "tx-auth")] },
            "duplicate",
        ],
        [
            "merges a bank push into the tap it belongs to",
            push("push", "You paid $6.40 at Blue Bottle", { card: "Payoneer" }),
            { ...capped, filed: [row("tx-tap")], ledger: [filedAs("tap", "tx-tap", { source: "wallet:visa" })] },
            "merge",
        ],
        [
            "settles a subscription's charge",
            push("charge", "Paid $9.99 to Netflix"),
            { ...capped, subscriptions: [netflix()] },
            "settle",
        ],
    ])("%s", (_case, write, known, kind) => {
        expect(decidePendingWrite(write, known).kind).toBe(kind);
    });

    it("holds a subscription's charge only when the chain cannot write it", () => {
        const decision = decidePendingWrite(push("march", "Paid $9.99 to Netflix"), {
            ...capped,
            subscriptions: [lastMonth],
        });

        expect(decision).toMatchObject({ kind: "land", otherwise: { kind: "hold" } });
    });
});

describe("the account and currency a card's charge is filed in", () => {
    const accountOf = (write: PendingWrite, known: Partial<PendingWriteFacts>) => {
        const decision = decidePendingWrite(write, facts(known));
        if (decision.kind !== "file") {
            throw new Error(`Decided ${decision.kind}, not a new entry`);
        }
        return {
            accountId: decision.account?.id ?? null,
            currency: decision.currency,
            waits: decision.filing.card?.waits,
        };
    };

    it("files a bank app's push under its account in the charge's currency", () => {
        const banks = ["USD", "EUR"].map((currency) => ({
            currency,
            id: `acc-payoneer-${currency}`,
            name: `Payoneer (${currency})`,
        }));
        const charge = (id: string, amount: string) =>
            push(id, `Card charge\nA charge of ${amount} was made to your Payoneer card XXXX-3111 (ANDALUCIA A PIE)`, {
                card: "Payoneer",
            });

        expect(accountOf(charge("usd", "11.63 USD"), { banks }).accountId).toBe("acc-payoneer-USD");
        expect(accountOf(charge("eur", "9.40 EUR"), { banks }).accountId).toBe("acc-payoneer-EUR");
    });

    it("files a Venezuelan bank's Bs. push in bolívares, not Bolivian bolivianos", () => {
        const charge = push(
            "bs",
            "Compra aprobada\nCompra por Bs. 4.150,50 en Panadería Sol con tu tarjeta terminada en 1234",
            { card: "Banesco" }
        );

        expect(charge.amount).toBe(4150.5);
        expect(accountOf(charge, { banks: [{ currency: "VES", id: "acc-banesco", name: "Banesco" }] })).toMatchObject({
            accountId: "acc-banesco",
            currency: "VES",
        });
    });

    it.each([
        ["takes the account's currency when nothing settles the symbol", "$6.40", "Plata Card", "acc-plata", "MXN"],
        ["takes the posting bank's currency over the account's", "$6.40", "Chase Sapphire Reserve", "acc-chase", "USD"],
        ["keeps the amount's own currency over the account's", "12,40 zł", "N26", "acc-n26", "PLN"],
        ["matches a yen charge to the card's yen account", "¥250", "Rakuten", "acc-rakuten-jpy", "JPY"],
        ["leaves a card that matches no account unattached", "$6.40", "Apple Card", null, null],
    ])("%s", (_case, amountText, card, accountId, currency) => {
        const filed = accountOf(walletWrite("a", { amountText, card }), { banks: [CHASE, N26, PLATA, ...RAKUTEN] });

        expect(filed).toMatchObject({ accountId, currency });
    });

    it.each([
        ["the posting bank's home currency", "Banesco", "Bs 500,00", null, "VES"],
        ["the device's currency when the app says nothing", "Mi Banco", "$120.00", "MXN", "MXN"],
        ["the posting bank over the device", "Chase", "$120.00", "MXN", "USD"],
        ["a Chinese app's yuan, not the yen", "Alipay", "¥250.00", "USD", "CNY"],
        ["a Chinese app's yuan under its Chinese name", "微信", "¥250.00", "USD", "CNY"],
        ["the yen when nothing says yuan", "Mi Banco", "¥250", "USD", "JPY"],
        ["the ledger's fallback when neither can be meant", "Banesco", "$120.00", "EUR", null],
    ])("reads a shared symbol by %s", (_case, card, amountText, deviceCurrency, currency) => {
        expect(accountOf(walletWrite("a", { amountText, card }), { deviceCurrency })).toMatchObject({ currency });
    });

    it.each([
        ["picks the account in the posting bank's currency", "Banorte", null, "acc-banorte-mxn"],
        ["leaves the account to the user when only the device names the currency", "Mi Banco", "MXN", null],
    ])("%s", (_case, card, deviceCurrency, accountId) => {
        const banks = [PLATA, ...inEachCurrency(card, ["MXN", "USD"])];
        const filed = accountOf(walletWrite("a", { amountText: "$350.00", card }), { banks, deviceCurrency });

        expect(filed).toMatchObject({ accountId, currency: "MXN" });
    });

    it.each([
        ["keeps the AI read's yuan over the yen default", "Mi Banco", "Pagaste ¥250.00 en Taobao", "USD", "CNY", "CNY"],
        ["ranks the posting bank over the AI read", "Chase", "You spent $120.00 at Starbucks", "MXN", "MXN", "USD"],
        ["ranks the device over the AI read", "Mi Banco", "Compraste $120.00 en OXXO", "MXN", "USD", "MXN"],
    ])("%s", (_case, card, text, deviceCurrency, aiCurrency, currency) => {
        const queued = walletWrite("a", { amount: 0, amountText: null, card, note: "", text });
        const reads = new Map([
            ["a", { amount: null, currency: aiCurrency, debt: null, kind: "purchase" as const, merchant: null }],
        ]);
        const write = readNotification(queued, reads);
        if (!write) {
            throw new Error(`The push "${text}" names no amount`);
        }

        expect(accountOf(write, { deviceCurrency })).toMatchObject({ currency });
    });

    it("leaves the account to the user when only the AI read names the currency", () => {
        const queued = walletWrite("a", {
            amount: 0,
            amountText: null,
            card: "Mi Banco",
            note: "",
            text: "Compraste $350.00",
        });
        const reads = new Map([
            ["a", { amount: null, currency: "MXN", debt: null, kind: "purchase" as const, merchant: null }],
        ]);
        const write = readNotification(queued, reads);
        if (!write) {
            throw new Error("The push names no amount");
        }

        expect(accountOf(write, { banks: inEachCurrency("Mi Banco", ["MXN", "USD"]) })).toMatchObject({
            accountId: null,
            currency: "MXN",
        });
    });

    it.each([
        ["waits on its card when the charge names its currency", "Binance Card", "USD", null, [CHASE, N26], true],
        ["waits on its card when the posting bank names the currency", "Banorte", null, null, [CHASE, N26], true],
        ["does not wait when only the device names the currency", "Binance Card", null, "MXN", [CHASE, N26], false],
        ["does not wait while the ledger has no accounts", "Binance Card", "USD", null, [], false],
    ])("%s", (_case, card, currency, deviceCurrency, banks, waits) => {
        const filed = accountOf(walletWrite("a", { card, currency }), { banks, deviceCurrency });

        expect(filed.waits).toBe(waits);
    });
});

describe("the name and category a pending write is filed under", () => {
    it("files a refund push as income and leaves its category to the merchant lookup", () => {
        const refund = push("refund", "Refund of $12.40 from STARBUCKS");

        expect(refund.income).toBe(true);
        expect(decidePendingWrite(refund, facts())).toMatchObject({ categoryId: null, kind: "file", lookup: true });
    });

    it("keeps the name of a person who was paid out of every lookup", () => {
        const queued = walletWrite("a", {
            amount: 0,
            amountText: null,
            note: "",
            text: "Pago móvil enviado a Leon Blanco por Bs. 850,00",
        });
        const read = { amount: 850, currency: "VES", debt: null, kind: "purchase", merchant: "Leon Blanco" } as const;
        const decided = (person: boolean) => {
            const write = readNotification(queued, new Map([["a", { ...read, person }]]));
            return write && decidePendingWrite(write, facts());
        };

        expect(decided(true)).toMatchObject({ categoryId: null, kind: "file", logoCandidate: false, lookup: false });
        expect(decided(false)).toMatchObject({ kind: "file", logoCandidate: true, lookup: true });
    });

    it("drops a pending write with no category to file it under", () => {
        const none = facts({ category: { fallback: null, known: null, lookups: false } });

        expect(decidePendingWrite(walletWrite("a"), none)).toStrictEqual({ kind: "drop" });
    });
});

describe("matchInstallmentPlan", () => {
    const draft = {
        amount: 15,
        amountText: "$15,00",
        counterparty: "Cashea",
        currency: "USD",
        date: 0,
        id: "push",
        installment: { number: 2, of: 6 },
        planId: null,
        source: null,
        text: "Cashea\nPagaste la cuota 2 de 6 por $15,00",
        verb: "paidBack",
    } as const;
    const plan = (id: string, note: string, overrides: Partial<OpenPlan> = {}): OpenPlan => ({
        currency: "USD",
        id,
        installmentsTotal: 6,
        note,
        rows: [
            { owed: 15, remaining: 0, sequence: 1, status: "paid" },
            { owed: 15, remaining: 15, sequence: 2, status: "unpaid" },
        ],
        ...overrides,
    });

    it("pays the plan that still owes that cuota at that price", () => {
        expect(matchInstallmentPlan([plan("tv", "TV"), plan("eur", "TV", { currency: "EUR" })], draft)).toBe("tv");
        expect(matchInstallmentPlan([plan("tv", "TV", { installmentsTotal: 12 })], draft)).toBeNull();
        expect(matchInstallmentPlan([plan("tv", "TV")], { ...draft, amount: 20 })).toBeNull();
        expect(matchInstallmentPlan([plan("tv", "TV")], { ...draft, installment: { number: 1, of: 6 } })).toBeNull();
        const behind = plan("tv", "TV", {
            rows: [
                { owed: 15, remaining: 15, sequence: 1, status: "unpaid" },
                { owed: 15, remaining: 15, sequence: 2, status: "unpaid" },
            ],
        });
        expect(matchInstallmentPlan([behind], draft)).toBeNull();
    });

    it("picks between two fitting plans only by the person's name in the order", () => {
        expect(matchInstallmentPlan([plan("tv", "TV at Cashea"), plan("bike", "Bike")], draft)).toBe("tv");
        expect(matchInstallmentPlan([plan("tv", "TV"), plan("bike", "Bike")], draft)).toBeNull();
    });
});
