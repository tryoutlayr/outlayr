import type { ImportSnapshot } from "../types";
import { readRialExport } from "./rial";
import { readTuCajaExport } from "./tu-caja";

export const FIXTURE_FALLBACK_CURRENCY = "USD";

type Reading =
    | { ok: true; snapshot: ImportSnapshot; currencyGuesses?: Record<string, string | null> }
    | { ok: false; error: string };

// The apps read Rial as text and Tu Caja as bytes; the fixtures go through the same entry points.
export const FIXTURE_SOURCES = {
    rial: {
        extension: "csv",
        read: (bytes: Uint8Array): Reading => {
            const reading = readRialExport(new TextDecoder("utf-8", { ignoreBOM: true }).decode(bytes));
            return reading.ok ? reading : { error: reading.error.kind, ok: false };
        },
    },
    "tu-caja": {
        extension: "xlsx",
        read: (bytes: Uint8Array): Reading => {
            const reading = readTuCajaExport(bytes, FIXTURE_FALLBACK_CURRENCY);
            return reading.ok
                ? { currencyGuesses: reading.reading.currencyGuesses, ok: true, snapshot: reading.reading.snapshot }
                : { error: reading.error.kind, ok: false };
        },
    },
} as const;

export type FixtureSource = keyof typeof FIXTURE_SOURCES;

export const isFixtureSource = (name: string): name is FixtureSource => Object.hasOwn(FIXTURE_SOURCES, name);

/** Fixtures are named `<source>-<slug>.<extension>`. */
export const fixtureSourceOf = (file: string): FixtureSource | undefined =>
    Object.keys(FIXTURE_SOURCES)
        .filter(isFixtureSource)
        .find((source) => file.startsWith(`${source}-`));

export interface SummaryLine {
    text: string;
    /** False for lines carrying amounts, titles or notes, which anonymizing changes on purpose. */
    comparable: boolean;
}

const signed = (income: boolean, amount: number, currency: string) => `${income ? "+" : "-"}${amount} ${currency}`;

const ref = (at: ReadonlyMap<string, number>, uid: string | null, prefix: string) =>
    uid == null ? "-" : `${prefix}${at.get(uid) ?? "?"}`;

const pair = (comparable: string, detail: string): SummaryLine[] => [
    { comparable: true, text: comparable },
    { comparable: false, text: `  ${detail}` },
];

/** One line per account, category, entry and transfer, in the order the parser returned them. */
export function summarizeReading(reading: Reading): SummaryLine[] {
    if (!reading.ok) {
        return [{ comparable: true, text: `error: ${reading.error}` }];
    }
    const { currencyGuesses, snapshot } = reading;
    const accountAt = new Map(snapshot.accounts.map((account, index) => [account.uid, index + 1]));
    const categoryAt = new Map(snapshot.categories.map((category, index) => [category.uid, index + 1]));
    return [
        {
            comparable: true,
            text: `default ${snapshot.defaultCurrency}, unread rows ${snapshot.unreadRowCount}, removed ${snapshot.removedEntryCount}, reminders ${snapshot.reminderCount}`,
        },
        ...snapshot.accounts.flatMap((account, index) =>
            pair(
                `account a${index + 1}: ${account.currency}${account.hidden ? " hidden" : ""}${account.removed ? " removed" : ""}${currencyGuesses === undefined ? "" : ` guess ${currencyGuesses[account.uid] ?? "-"}`}`,
                `${account.title} stored ${account.storedBalance ?? "-"} opening ${account.openingBalance ?? "-"} ${account.openingDay ?? ""}`.trimEnd()
            )
        ),
        ...snapshot.categories.map((category, index) => ({
            comparable: true,
            text: `category c${index + 1}: ${category.income ? "income" : "expense"} ${category.title} parent ${ref(categoryAt, category.parentUid, "c")}`,
        })),
        ...snapshot.entries.flatMap((entry) =>
            pair(
                `entry ${entry.day} ${entry.income ? "income" : "expense"} ${entry.currency} ${ref(accountAt, entry.accountUid, "a")} ${ref(categoryAt, entry.categoryUid, "c")}${entry.note === "" ? "" : " note"}`,
                `${signed(entry.income, entry.amount, entry.currency)} account ${entry.accountAmount ?? "-"} default ${entry.defaultAmount ?? "-"} ${JSON.stringify(entry.note)}`
            )
        ),
        ...snapshot.transfers.flatMap((transfer) =>
            pair(
                `transfer ${transfer.day} ${ref(accountAt, transfer.fromAccountUid, "a")} ${transfer.fromCurrency} -> ${ref(accountAt, transfer.toAccountUid, "a")} ${transfer.toCurrency}`,
                `${transfer.fromAmount} -> ${transfer.toAmount} ${JSON.stringify(transfer.note)}`
            )
        ),
    ];
}

export const summaryText = (lines: readonly SummaryLine[]) => `${lines.map((line) => line.text).join("\n")}\n`;
