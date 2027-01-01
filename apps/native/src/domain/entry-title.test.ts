import { describe, expect, it } from "vite-plus/test";

import { entryTitle } from "./entry-title";

const t = (key: string) => key;

describe("entryTitle", () => {
    it("names a row saved with no note and no category", () => {
        const bare = { categoryName: null, note: "" };

        expect(entryTitle({ ...bare, income: false }, t)).toBe("common.expense");
        expect(entryTitle({ ...bare, income: true }, t)).toBe("common.income");
        expect(entryTitle({ ...bare, income: false, transferId: "email-transfer" }, t)).toBe("transfers.field.fee");
    });
});
