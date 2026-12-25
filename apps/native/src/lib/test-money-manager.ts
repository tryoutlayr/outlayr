import { readMoneyManagerArchive } from "@outlayr/importer/sources/money-manager/archive";
import { readMoneyManagerSnapshot } from "@outlayr/importer/sources/money-manager/snapshot";
import type { SqlAll } from "@outlayr/importer/sources/money-manager/snapshot";
import type { OutlayrLedgerState } from "@outlayr/importer/types";
import { deviceOffset } from "@outlayr/money/ledger-zone";
import BetterSqlite3 from "better-sqlite3";

import { presetLabel } from "@/data/categories-core";
import { buildMoneyManagerFixture } from "@/domain/app-import/fixture";

export const emptyLedger: OutlayrLedgerState = {
    accounts: [],
    budgetCategoryIds: [],
    presetLabel: (preset) => presetLabel(preset),
    categories: [],
    currency: "USD",
    currencyChosen: false,
    entries: [],
    offsetAt: deviceOffset,
};

export function openMoneyManagerSnapshot(
    options?: Parameters<typeof buildMoneyManagerFixture>[0]
): ReturnType<typeof readMoneyManagerSnapshot> {
    const archive = readMoneyManagerArchive(buildMoneyManagerFixture(options));
    if (!archive.ok) {
        throw new Error(archive.error.kind);
    }
    const sqlite = new BetterSqlite3(Buffer.from(archive.database));
    try {
        const all: SqlAll = (sql) => sqlite.prepare(sql).all() as Record<string, unknown>[];
        return readMoneyManagerSnapshot(all);
    } finally {
        sqlite.close();
    }
}
