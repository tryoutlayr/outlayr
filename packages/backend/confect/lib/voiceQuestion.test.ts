import { describe, expect, it } from "vite-plus/test";

import { normalizeQuestion } from "./voiceQuestion";

const periodOf = (from: string, to: string) =>
    normalizeQuestion(
        {
            accountName: "",
            categoryName: "",
            from,
            matching: "",
            offset: 0,
            subject: "upcoming",
            to,
            unit: "none",
        },
        { accounts: [], categoryTree: [], currency: "USD", today: "2026-09-03" }
    ).period;

describe("a question's dates", () => {
    it("keeps a stretch the calendar has", () => {
        expect(periodOf("2026-09-10", "2026-10-31")).toStrictEqual({
            from: "2026-09-10",
            kind: "range",
            to: "2026-10-31",
        });
    });

    // The phone walks every charge up to the last day, so a day centuries away would freeze it.
    it.each([
        ["2026-09-10", "9999-12-31"],
        ["2026-09-10", "2027-02-31"],
        ["2026-10-31", "2026-09-10"],
    ])("drops %s to %s", (from, to) => {
        expect(periodOf(from, to)).toBeNull();
    });
});
