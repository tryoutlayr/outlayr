import { describe, expect, it } from "vite-plus/test";

import { calculatorAmountText } from "./format";

describe("calculator amount display", () => {
    it("keeps the sign a subtraction leaves, unlike the ledger's amount formatter", () => {
        expect(calculatorAmountText(-12.5, "USD", "en")).toBe("-$12.50");
        expect(calculatorAmountText(12.5, "USD", "en")).toBe("$12.50");
    });
});
