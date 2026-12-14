import { describe, expect, it, test } from "vite-plus/test";

import { calculatorAmountText, plainAmountText, rateValueText } from "./format";

describe("calculator amount display", () => {
    it("keeps the sign a subtraction leaves, unlike the ledger's amount formatter", () => {
        expect(calculatorAmountText(-12.5, "USD", "en")).toBe("-$12.50");
        expect(calculatorAmountText(12.5, "USD", "en")).toBe("$12.50");
    });
});

test("keeps small and high-precision rates legible in the local number format", () => {
    expect(rateValueText("0.000038", "USD", "en")).toContain("0.000038");
    expect(rateValueText(0.00000001, "USD", "en")).toContain("0.00000001");
    expect(rateValueText("9876543.0001234567", "VES", "en")).toContain("9,876,543.0001234567");
});

test("writes shared amounts for bank apps: no group separators and a period decimal", () => {
    expect(plainAmountText(1876.59, "VES")).toBe("Bs. 1876.59");
    expect(plainAmountText(-1_234_567.5, "USD")).toBe("-$1234567.50");
    expect(plainAmountText(1500, "JPY")).toBe("¥1500");
});
