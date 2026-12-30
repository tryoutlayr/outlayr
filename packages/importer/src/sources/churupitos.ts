import { isPickableCurrency, isUsdValued } from "@outlayr/money/currency";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";

import type { ImportSnapshot, SourceAccount, SourceCategory, SourceEntry, SourceTransfer } from "../types";
import { isoDay } from "./iso-day";

export type ChurupitosReadError =
    | { kind: "notExport"; detail: "not_json" | "wrong_format" }
    | { kind: "newer"; detail: "newer_version"; version: number }
    | { kind: "damaged"; detail: "invalid_structure" };

export type ChurupitosReading = { ok: true; snapshot: ImportSnapshot } | { ok: false; error: ChurupitosReadError };

// Churupitos has no export yet, so this shape is ours. Check it against a real file before release.
const nullableString = Schema.NullOr(Schema.String);

const movementBase = {
    id: Schema.String,
    date: Schema.String,
    createdAt: Schema.String,
};

const AccountRowSchema = Schema.Struct({
    id: Schema.String,
    name: Schema.String,
    kind: Schema.String,
    currency: Schema.String,
    balance: Schema.String,
    color: Schema.optional(nullableString),
    archived: Schema.Boolean,
});

const CategoryRowSchema = Schema.Struct({
    id: Schema.String,
    name: Schema.String,
    type: Schema.Literals(["income", "expense"]),
    parentId: Schema.optional(nullableString),
    color: Schema.optional(nullableString),
    archived: Schema.Boolean,
    monthlyBudgetUsd: Schema.optional(nullableString),
});

const FeeSchema = Schema.Struct({
    accountId: Schema.String,
    amount: Schema.String,
});

const OpeningBalanceRowSchema = Schema.Struct({
    ...movementBase,
    type: Schema.Literal("openingBalance"),
    accountId: Schema.String,
    amount: Schema.String,
});

const AdjustmentRowSchema = Schema.Struct({
    ...movementBase,
    type: Schema.Literal("adjustment"),
    accountId: Schema.String,
    amount: Schema.String,
});

const entryFields = {
    ...movementBase,
    accountId: nullableString,
    categoryId: nullableString,
    amount: Schema.String,
    currency: Schema.String,
    unitsPerUsd: Schema.optional(nullableString),
    description: Schema.optional(nullableString),
    notes: Schema.optional(nullableString),
};

const IncomeRowSchema = Schema.Struct({ ...entryFields, type: Schema.Literal("income") });
const ExpenseRowSchema = Schema.Struct({ ...entryFields, type: Schema.Literal("expense") });

const TransferRowSchema = Schema.Struct({
    ...movementBase,
    type: Schema.Literal("transfer"),
    fromAccountId: Schema.String,
    toAccountId: Schema.String,
    fromAmount: Schema.String,
    toAmount: Schema.String,
    fee: Schema.optional(Schema.NullOr(FeeSchema)),
    description: Schema.optional(nullableString),
    notes: Schema.optional(nullableString),
});

const MovementRowSchema = Schema.Union([
    OpeningBalanceRowSchema,
    AdjustmentRowSchema,
    IncomeRowSchema,
    ExpenseRowSchema,
    TransferRowSchema,
]);

type AccountRow = typeof AccountRowSchema.Type;
type CategoryRow = typeof CategoryRowSchema.Type;
type BalanceRow = typeof OpeningBalanceRowSchema.Type | typeof AdjustmentRowSchema.Type;
type EntryRow = typeof IncomeRowSchema.Type | typeof ExpenseRowSchema.Type;
type TransferRow = typeof TransferRowSchema.Type;
type MovementRow = typeof MovementRowSchema.Type;

const decodeRecord = Schema.decodeUnknownOption(Schema.Record(Schema.String, Schema.Unknown));
const decodeFinite = Schema.decodeUnknownOption(Schema.Finite);
const decodeAccountRow = Schema.decodeUnknownOption(AccountRowSchema);
const decodeCategoryRow = Schema.decodeUnknownOption(CategoryRowSchema);
const decodeMovementRow = Schema.decodeUnknownOption(MovementRowSchema);

const DECIMAL = /^-?\d+(?:\.\d+)?$/;
const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;
const INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/;
const HEX_COLOR = /^#[0-9A-Fa-f]{6}$/;

function decimalOf(value: string): number | null {
    if (!DECIMAL.test(value)) {
        return null;
    }
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
}

function dayOf(value: string): string | null {
    const match = DAY.exec(value);
    if (match == null) {
        return null;
    }
    return isoDay(Number(match[1]), Number(match[2]), Number(match[3]));
}

function instantOf(value: string): number | null {
    if (!INSTANT.test(value) || dayOf(value.slice(0, 10)) == null) {
        return null;
    }
    const parsed = Date.parse(value);
    return Number.isFinite(parsed) ? parsed : null;
}

function colorOf(value: string | null | undefined): string | null {
    return value != null && HEX_COLOR.test(value) ? value : null;
}

function iconOf(kind: string): string {
    switch (kind) {
        case "bank": {
            return "bank";
        }
        case "cash": {
            return "cash";
        }
        case "wallet":
        case "exchange": {
            return "online_wallet";
        }
        case "credit": {
            return "credit_card";
        }
        default: {
            return "other";
        }
    }
}

function noteOf(description: string | null | undefined, notes: string | null | undefined): string {
    const title = (description ?? "").trim();
    const body = (notes ?? "").trim();
    if (title === "") {
        return body;
    }
    return body === "" || body === title ? title : `${title}\n${body}`;
}

function isUnknownArray(value: unknown): value is readonly unknown[] {
    return Array.isArray(value);
}

function noteEarliestDay(days: Map<string, string>, uid: string, day: string): void {
    const current = days.get(uid);
    if (current == null || day < current) {
        days.set(uid, day);
    }
}

function roundedCents(amount: number): number {
    return Math.round(amount * 100) / 100;
}

interface AccountInfo {
    currency: string;
    supported: boolean;
    uid: string;
}

interface CategoryInfo {
    income: boolean;
    uid: string;
}

interface MovementTime {
    createdAt: number;
    day: string;
}

function readTime(row: MovementRow): MovementTime | null {
    const day = dayOf(row.date);
    const createdAt = instantOf(row.createdAt);
    if (day == null || createdAt == null) {
        return null;
    }
    return { createdAt, day };
}

interface Root {
    accounts: readonly unknown[];
    categories: readonly unknown[];
    movements: readonly unknown[];
    version: number;
}

type RootReading = { ok: true; root: Root } | { ok: false; error: ChurupitosReadError };

function readRoot(text: string): RootReading {
    const source = text.codePointAt(0) === 0xfe_ff ? text.slice(1) : text;
    let parsed: unknown;
    try {
        parsed = JSON.parse(source);
    } catch {
        return { error: { detail: "not_json", kind: "notExport" }, ok: false };
    }
    const decodedRecord = decodeRecord(parsed);
    if (Option.isNone(decodedRecord)) {
        return { error: { detail: "wrong_format", kind: "notExport" }, ok: false };
    }
    const root = decodedRecord.value;
    if (root.format !== "churupitos-export") {
        return { error: { detail: "wrong_format", kind: "notExport" }, ok: false };
    }
    const version = decodeFinite(root.version);
    if (Option.isSome(version) && Number.isInteger(version.value) && version.value > 1) {
        return { error: { detail: "newer_version", kind: "newer", version: version.value }, ok: false };
    }
    if (Option.isNone(version) || version.value !== 1) {
        return { error: { detail: "invalid_structure", kind: "damaged" }, ok: false };
    }
    const accountInput = root.accounts;
    const categoryInput = root.categories;
    const movementInput = root.movements;
    if (!isUnknownArray(accountInput) || !isUnknownArray(categoryInput) || !isUnknownArray(movementInput)) {
        return { error: { detail: "invalid_structure", kind: "damaged" }, ok: false };
    }
    return {
        ok: true,
        root: {
            accounts: accountInput,
            categories: categoryInput,
            movements: movementInput,
            version: version.value,
        },
    };
}

function readAccounts(rows: readonly unknown[]) {
    const accounts: SourceAccount[] = [];
    const infoById = new Map<string, AccountInfo>();
    let unread = 0;
    for (const [position, value] of rows.entries()) {
        const decoded = decodeAccountRow(value);
        if (Option.isNone(decoded)) {
            unread += 1;
            continue;
        }
        const row: AccountRow = decoded.value;
        const balance = decimalOf(row.balance);
        if (balance == null) {
            unread += 1;
            continue;
        }
        const currency = row.currency.trim().toUpperCase();
        const uid = `churupitos:account:${row.id}`;
        const supported = isPickableCurrency(currency);
        infoById.set(row.id, { currency, supported, uid });
        if (!supported) {
            continue;
        }
        accounts.push({
            currency,
            hidden: row.archived,
            mmColor: colorOf(row.color),
            mmIcon: iconOf(row.kind),
            position,
            removed: false,
            storedBalance: roundedCents(balance),
            title: row.name.trim(),
            uid,
        });
    }
    return { accounts, infoById, unread };
}

function readCategories(rows: readonly unknown[]) {
    const infoById = new Map<string, CategoryInfo>();
    const parsedRows: { limit: number | null; position: number; row: CategoryRow }[] = [];
    let unread = 0;
    for (const [position, value] of rows.entries()) {
        const decoded = decodeCategoryRow(value);
        if (Option.isNone(decoded)) {
            unread += 1;
            continue;
        }
        const row: CategoryRow = decoded.value;
        let monthlyBudget: number | null = null;
        if (row.monthlyBudgetUsd != null) {
            monthlyBudget = decimalOf(row.monthlyBudgetUsd);
            if (monthlyBudget == null) {
                unread += 1;
                continue;
            }
        }
        const income = row.type === "income";
        infoById.set(row.id, { income, uid: `churupitos:category:${row.id}` });
        parsedRows.push({
            limit: !income && monthlyBudget != null && monthlyBudget > 0 ? monthlyBudget : null,
            position,
            row,
        });
    }
    const categories: SourceCategory[] = parsedRows.map(({ limit, position, row }) => {
        const income = row.type === "income";
        const parent = row.parentId == null ? undefined : infoById.get(row.parentId);
        return {
            income,
            limit,
            mmColor: colorOf(row.color),
            mmIcon: null,
            parentUid: parent != null && parent.income === income ? parent.uid : null,
            position,
            removed: false,
            title: row.name.trim(),
            uid: `churupitos:category:${row.id}`,
        };
    });
    return { categories, infoById, unread };
}

interface MovementContext {
    accountInfoById: ReadonlyMap<string, AccountInfo>;
    categoryInfoById: ReadonlyMap<string, CategoryInfo>;
    entries: SourceEntry[];
    transfers: SourceTransfer[];
    openingBalances: Map<string, number>;
    openingDays: Map<string, string>;
    adjustmentDays: Map<string, string>;
}

function readBalanceMovement(row: BalanceRow, time: MovementTime, context: MovementContext): number {
    const amount = decimalOf(row.amount);
    if (amount == null) {
        return 1;
    }
    const account = context.accountInfoById.get(row.accountId);
    if (account == null || !account.supported) {
        return 1;
    }
    context.openingBalances.set(account.uid, (context.openingBalances.get(account.uid) ?? 0) + amount);
    const days = row.type === "openingBalance" ? context.openingDays : context.adjustmentDays;
    noteEarliestDay(days, account.uid, time.day);
    return 0;
}

function readEntryMovement(row: EntryRow, time: MovementTime, context: MovementContext): number {
    const income = row.type === "income";
    const amount = decimalOf(row.amount);
    if (amount == null || amount <= 0) {
        return 1;
    }
    const currency = row.currency.trim().toUpperCase();
    if (!isPickableCurrency(currency)) {
        return 1;
    }
    let unitsPerUsd: number | null = null;
    if (row.unitsPerUsd != null) {
        unitsPerUsd = decimalOf(row.unitsPerUsd);
        if (unitsPerUsd == null || unitsPerUsd <= 0) {
            return 1;
        }
    }
    const account = row.accountId == null ? undefined : context.accountInfoById.get(row.accountId);
    if (account != null && !account.supported) {
        return 1;
    }
    const category = row.categoryId == null ? undefined : context.categoryInfoById.get(row.categoryId);
    let defaultAmount: number | null = null;
    if (isUsdValued(currency)) {
        defaultAmount = amount;
    } else if (unitsPerUsd != null) {
        defaultAmount = amount / unitsPerUsd;
    }
    let accountAmount: number | null = null;
    if (account != null) {
        if (account.currency === currency) {
            accountAmount = amount;
        } else if (isUsdValued(account.currency)) {
            accountAmount = defaultAmount;
        }
        // Without the amount the account was charged, the balance match would count the entry twice.
        if (accountAmount == null) {
            return 1;
        }
    }
    context.entries.push({
        accountAmount,
        accountUid: account?.uid ?? null,
        amount,
        categoryUid: category != null && category.income === income ? category.uid : null,
        createdAt: time.createdAt,
        currency,
        day: time.day,
        defaultAmount,
        income,
        note: noteOf(row.description, row.notes),
        uid: `churupitos:tx:${row.id}`,
    });
    return 0;
}

type FeeReading = { ok: true; fee: { accountId: string; amount: number } | null } | { ok: false };

function readFee(fee: TransferRow["fee"]): FeeReading {
    if (fee == null) {
        return { fee: null, ok: true };
    }
    const amount = decimalOf(fee.amount);
    if (amount == null || amount <= 0) {
        return { ok: false };
    }
    return { fee: { accountId: fee.accountId, amount }, ok: true };
}

function pushTransfer(
    row: TransferRow,
    time: MovementTime,
    context: MovementContext,
    sides: { from: AccountInfo | null; to: AccountInfo | null },
    amounts: { from: number; to: number }
): void {
    const { from, to } = sides;
    const note = noteOf(row.description, row.notes);
    const uid = `churupitos:transfer:${row.id}`;
    if (from != null && to != null) {
        context.transfers.push({
            createdAt: time.createdAt,
            day: time.day,
            fromAccountUid: from.uid,
            fromAmount: amounts.from,
            fromCurrency: from.currency,
            note,
            toAccountUid: to.uid,
            toAmount: amounts.to,
            toCurrency: to.currency,
            uid,
        });
    } else if (from != null) {
        context.transfers.push({
            createdAt: time.createdAt,
            day: time.day,
            fromAccountUid: from.uid,
            fromAmount: amounts.from,
            fromCurrency: from.currency,
            note,
            toAccountUid: null,
            toAmount: amounts.from,
            toCurrency: from.currency,
            uid,
        });
    } else if (to != null) {
        context.transfers.push({
            createdAt: time.createdAt,
            day: time.day,
            fromAccountUid: null,
            fromAmount: amounts.to,
            fromCurrency: to.currency,
            note,
            toAccountUid: to.uid,
            toAmount: amounts.to,
            toCurrency: to.currency,
            uid,
        });
    }
}

function addFeeEntry(
    row: TransferRow,
    time: MovementTime,
    context: MovementContext,
    fee: { accountId: string; amount: number }
): number {
    const account = context.accountInfoById.get(fee.accountId);
    if (account == null || !account.supported) {
        return 1;
    }
    const description = (row.description ?? "").trim();
    context.entries.push({
        accountAmount: fee.amount,
        accountUid: account.uid,
        amount: fee.amount,
        categoryUid: null,
        createdAt: time.createdAt,
        currency: account.currency,
        day: time.day,
        defaultAmount: isUsdValued(account.currency) ? fee.amount : null,
        income: false,
        note: description === "" ? "Comisión" : `Comisión: ${description}`,
        uid: `churupitos:fee:${row.id}`,
    });
    return 0;
}

function readTransferMovement(row: TransferRow, time: MovementTime, context: MovementContext): number {
    if (row.fromAccountId === row.toAccountId) {
        return 1;
    }
    const fromAmount = decimalOf(row.fromAmount);
    const toAmount = decimalOf(row.toAmount);
    if (fromAmount == null || fromAmount <= 0 || toAmount == null || toAmount <= 0) {
        return 1;
    }
    const parsedFee = readFee(row.fee);
    if (!parsedFee.ok) {
        return 1;
    }
    const from = context.accountInfoById.get(row.fromAccountId);
    const to = context.accountInfoById.get(row.toAccountId);
    const fromSide = from != null && from.supported ? from : null;
    const toSide = to != null && to.supported ? to : null;
    pushTransfer(row, time, context, { from: fromSide, to: toSide }, { from: fromAmount, to: toAmount });
    const unreadTransfer = fromSide == null && toSide == null ? 1 : 0;
    if (parsedFee.fee == null) {
        return unreadTransfer;
    }
    return Math.max(unreadTransfer, addFeeEntry(row, time, context, parsedFee.fee));
}

function readMovements(rows: readonly unknown[], context: MovementContext): number {
    let unread = 0;
    for (const value of rows) {
        const decoded = decodeMovementRow(value);
        if (Option.isNone(decoded)) {
            unread += 1;
            continue;
        }
        const row = decoded.value;
        const time = readTime(row);
        if (time == null) {
            unread += 1;
            continue;
        }
        switch (row.type) {
            case "openingBalance":
            case "adjustment": {
                unread += readBalanceMovement(row, time, context);
                break;
            }
            case "income":
            case "expense": {
                unread += readEntryMovement(row, time, context);
                break;
            }
            case "transfer": {
                unread += readTransferMovement(row, time, context);
                break;
            }
            default: {
                unread += 1;
                break;
            }
        }
    }
    return unread;
}

export function readChurupitosExport(text: string): ChurupitosReading {
    const rootReading = readRoot(text);
    if (!rootReading.ok) {
        return rootReading;
    }
    const { root } = rootReading;
    const accountReading = readAccounts(root.accounts);
    const categoryReading = readCategories(root.categories);
    const context: MovementContext = {
        accountInfoById: accountReading.infoById,
        adjustmentDays: new Map(),
        categoryInfoById: categoryReading.infoById,
        entries: [],
        openingBalances: new Map(),
        openingDays: new Map(),
        transfers: [],
    };
    const movementUnread = readMovements(root.movements, context);
    const accounts = accountReading.accounts.map((account) => ({
        ...account,
        openingBalance: roundedCents(context.openingBalances.get(account.uid) ?? 0),
        openingDay: context.openingDays.get(account.uid) ?? context.adjustmentDays.get(account.uid),
    }));
    return {
        ok: true,
        snapshot: {
            accounts,
            categories: categoryReading.categories,
            defaultCurrency: "USD",
            entries: context.entries,
            reminderCount: 0,
            removedEntryCount: 0,
            transfers: context.transfers,
            unreadRowCount: accountReading.unread + categoryReading.unread + movementUnread,
            version: root.version,
        },
    };
}
