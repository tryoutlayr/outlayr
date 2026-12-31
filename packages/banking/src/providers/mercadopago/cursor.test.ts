import { describe, expect, it } from "vite-plus/test";

import { cursorAfter, FIRST_CURSOR, PAGE_LIMIT, resumeFrom } from "./cursor";

const HOUR = 3_600_000;
const NOON = Date.parse("2026-12-20T12:00:00Z");

const page = (at: readonly number[], total: number | null = null) => ({
    payments: at.map((time) => ({
        currency_id: "CLP",
        date_last_updated: new Date(time).toISOString(),
        id: 1,
        status: "approved",
        transaction_amount: 1,
    })),
    total,
});

const same = (at: number) => page(Array.from({ length: PAGE_LIMIT }, () => at));

describe("payment cursor", () => {
    it("moves by date, and by offset only past payments that share an instant", () => {
        const first = cursorAfter(FIRST_CURSOR, same(NOON));
        expect(first).toStrictEqual({ caughtUp: false, from: NOON, offset: 0 });
        const second = cursorAfter(first, same(NOON));
        expect(second).toStrictEqual({ caughtUp: false, from: NOON, offset: PAGE_LIMIT / 2 });
        expect(cursorAfter(second, page([NOON + 1]))).toStrictEqual({ caughtUp: true, from: NOON + 1, offset: 0 });
    });

    it("keeps going past a short page while the search counts more", () => {
        expect(cursorAfter(FIRST_CURSOR, page([NOON], 3))).toStrictEqual({ caughtUp: false, from: NOON, offset: 0 });
        expect(cursorAfter(FIRST_CURSOR, page([], 3)).caughtUp).toBeTruthy();
    });

    it("steps back over the overlap once it caught up, never in the middle of a walk", () => {
        expect(resumeFrom({ caughtUp: true, from: NOON, offset: 0 }).from).toBe(NOON - HOUR);
        expect(resumeFrom({ caughtUp: false, from: NOON, offset: 50 })).toStrictEqual({
            caughtUp: false,
            from: NOON,
            offset: 50,
        });
    });
});
