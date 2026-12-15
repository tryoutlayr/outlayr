import { isoDay } from "@outlayr/money/ledger-zone";
import { DEVICE_ZONE, zonedCalendar } from "@outlayr/money/zoned-calendar";
import { sql } from "drizzle-orm";
import { describe, expect, it } from "vite-plus/test";

import { transactions, transfers } from "@/db/schema";
import { migratedDatabase } from "@/db/test-database";
import { nextClockTick } from "@/domain/clock";
import { formatDayHeader, formatTime } from "@/domain/dates";
import { groupByDay } from "@/domain/day-sections";
import { cursorEnd, cursorStart } from "@/domain/log-period-cursor";
import { previousPeriodWindow } from "@/domain/period-window";

import { settledAccountsCellQuery } from "./cell-query";
import { resolveLedgerZone } from "./ledger-zone";
import { logSplitMs, logTailRowsQuery, logWindowDaysQuery, logWindowRowsQuery } from "./transactions-core";
import { settledTransfersQuery } from "./transfer-cells";
import { zoneDayKeySql } from "./zone-day-key";

const caracas = resolveLedgerZone("America/Caracas", "Europe/Madrid", true);
const madrid = resolveLedgerZone("Europe/Madrid", null, true);

function entry(date: Date, id: string) {
    const { day, month } = zonedCalendar(caracas).calendar(date);
    return { id, date, day, month, amount: 5, currency: "USD", income: false, updatedAt: date };
}

describe("ledger days in the Log", () => {
    it("keeps both sides of Madrid midnight in one Caracas page and subtotal at the head/tail split", async () => {
        const db = migratedDatabase();
        const device = zonedCalendar(madrid);
        const home = zonedCalendar(caracas);
        const dates = [device.at(2025, 6, 1, 23, 55), device.at(2025, 6, 2, 0, 5), device.at(2025, 6, 2, 5, 59)];
        const start = home.at(2025, 6, 1);
        await db
            .insert(transactions)
            .values([
                entry(new Date(start.getTime() - 1), "older"),
                ...dates.map((date, index) => entry(date, String(index))),
            ]);

        const now = home.at(2025, 6, 31, 23).getTime();
        const split = logSplitMs(now, caracas);
        expect(split).toBe(start.getTime());
        await expect(logWindowDaysQuery(db, now, 1)).resolves.toStrictEqual([{ day: start }]);
        const rows = await logWindowRowsQuery(db, now, split);
        expect(rows.map((row) => row.id)).toStrictEqual(["2", "1", "0"]);
        const older = await logTailRowsQuery(db, 0, split);
        expect(older.map((row) => row.id)).toStrictEqual(["older"]);
        expect(groupByDay(rows, "USD", undefined, caracas)).toMatchObject([{ day: start, total: -15 }]);
        const late = device.at(2025, 6, 2, 5, 59);
        expect(cursorStart("day", late, 1, caracas)).toStrictEqual(start);
        expect(formatTime(late, true, "en", caracas)).toBe("23:59");
        expect(formatDayHeader(start, late, "en", caracas)).toBe("TODAY");
        expect(nextClockTick(late.getTime(), caracas)).toBe(60_000);
    });

    it("does not carry Santiago's missing midnight into the next day filter or clock tick", () => {
        const zone = resolveLedgerZone("America/Santiago", null, true);
        const start = new Date("2024-09-08T04:00:00Z");
        const end = new Date("2024-09-09T03:00:00Z");
        expect(cursorEnd("day", start, 1, zone)).toStrictEqual(end);
        expect(previousPeriodWindow("day", start, start, zone).start).toStrictEqual(new Date("2024-09-07T04:00:00Z"));
        expect(nextClockTick(start.getTime(), zone)).toBe(end.getTime() - start.getTime());
    });

    it("keeps device wall time, section dates and the next local midnight together", () => {
        const late = new Date(2025, 11, 31, 23, 58);
        const next = new Date(2026, 0, 1);
        expect(formatTime(late, false, "en", DEVICE_ZONE)).toBe("11:58 PM");
        expect(formatDayHeader(late, next, "en", DEVICE_ZONE)).toBe("YESTERDAY");
        expect(nextClockTick(late.getTime(), DEVICE_ZONE)).toBe(next.getTime() - late.getTime());
        const rows = [entry(late, "late"), entry(next, "next")];
        expect(groupByDay(rows, "USD", undefined, DEVICE_ZONE).map((section) => section.day)).toStrictEqual([
            next,
            new Date(2025, 11, 31),
        ]);
    });
});

describe("SQLite plot days", () => {
    it("preserves the device SQL verbatim", () => {
        const db = migratedDatabase();
        const built = zoneDayKeySql(transactions.date, DEVICE_ZONE, { start: 0, end: 1 });
        const legacy = sql`strftime('%Y-%m-%d', ${transactions.date} / 1000, 'unixepoch', 'localtime')`;
        expect(db.select({ day: built }).from(transactions).toSQL()).toStrictEqual(
            db.select({ day: legacy }).from(transactions).toSQL()
        );
    });

    it("splits both transfer legs at home midnight within one UTC rate day", async () => {
        const db = migratedDatabase({ foreignKeys: false });
        const midnight = Date.parse("2025-01-01T04:00:00Z");
        for (const ms of [midnight - 1, midnight]) {
            const date = new Date(ms);
            const { day, month } = zonedCalendar(caracas).calendar(date);
            await db.insert(transfers).values({
                id: String(ms),
                date,
                day,
                month,
                dateCreated: date,
                updatedAt: date,
                fromAccountId: "a",
                fromAmount: 5,
                fromCurrency: "USD",
                toAccountId: "b",
                toAmount: 5,
                toCurrency: "USD",
            });
        }
        const cells = await settledTransfersQuery(db, new Date(midnight), undefined, caracas);
        for (const account of ["a", "b"]) {
            const days = cells.filter((cell) => cell.accountId === account).map((cell) => cell.plotDay);
            expect(days.toSorted()).toStrictEqual(["2024-12-31", "2025-01-01"]);
        }
    });

    it.each([
        [
            "Europe/Madrid",
            [
                "2024-03-30T23:00Z",
                "2024-03-31T01:00Z",
                "2024-03-31T22:00Z",
                "2024-10-26T22:00Z",
                "2024-10-27T01:00Z",
                "2024-10-27T23:00Z",
            ],
        ],
        ["America/Santiago", ["2024-09-07T04:00Z", "2024-09-08T04:00Z", "2024-09-09T03:00Z"]],
        ["America/Caracas", ["2024-03-31T04:00Z", "2024-10-27T04:00Z"]],
    ] as const)("plots each instant in %s across changes without moving its UTC rate day", async (name, edges) => {
        const db = migratedDatabase({ foreignKeys: false });
        const zone = resolveLedgerZone(name, null, true);
        const instants = edges.flatMap((edge) => [Date.parse(edge) - 1, Date.parse(edge)]);
        await db.insert(transactions).values(
            instants.map((ms, index) => ({
                ...entry(new Date(ms), String(index)),
                accountId: String(index),
            }))
        );
        const cells = await settledAccountsCellQuery(db, new Date(Math.max(...instants)), undefined, zone);
        const byAccount = new Map(cells.map((cell) => [cell.accountId, cell]));
        for (const [index, ms] of instants.entries()) {
            expect(byAccount.get(String(index))).toMatchObject({
                dateKey: isoDay(ms, 0),
                plotDay: isoDay(ms, zone.offsetAt(ms)),
            });
        }
    });
});
