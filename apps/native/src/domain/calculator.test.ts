import { describe, expect, it } from "vite-plus/test";

import {
    amountTextFor,
    convertAmount,
    INITIAL_ARITHMETIC,
    parseAmountText,
    pressEquals,
    pressOperator,
    roundToCurrency,
    swapCalculator,
} from "./calculator";

const USD_VES = { base: "USD", quote: "VES", value: 1200 };

function equals(left: number, operator: "add" | "divide" | "multiply" | "subtract", right: number) {
    const armed = pressOperator(INITIAL_ARITHMETIC, operator, left);
    return pressEquals(armed.state, right);
}

describe("calculator arithmetic", () => {
    it("runs the 18 + 7 = 25 chain the request flow quotes", () => {
        const result = equals(18, "add", 7);
        expect(result.error).toBeNull();
        expect(result.value).toBe(25);
    });

    it("evaluates a pending operation before arming the next one", () => {
        const plus = pressOperator(INITIAL_ARITHMETIC, "add", 18);
        // Typing 7 commits the operand; the next operator may now consume it.
        const multiplied = pressOperator({ ...plus.state, replace: false }, "multiply", 7);
        expect(multiplied.value).toBe(25);
        expect(multiplied.state.accumulator).toBe(25);
        expect(multiplied.state.pending).toBe("multiply");
    });

    it("repeats the last operation when equals is pressed again", () => {
        const first = equals(25, "add", 7);
        const second = pressEquals(first.state, 32);
        expect(second.value).toBe(39);
    });

    it("does not divide by zero or produce a non-finite figure", () => {
        const divided = equals(10, "divide", 0);
        expect(divided.value).toBeNull();
        expect(divided.error).toBe("divideByZero");

        const overflow = equals(1e308, "multiply", 10);
        expect(overflow.value).toBeNull();
        expect(overflow.error).toBe("notFinite");
    });

    it("rounds a binary sum at the currency's minor units", () => {
        const result = equals(0.1, "add", 0.2);
        expect(result.error).toBeNull();
        expect(roundToCurrency(result.value ?? 0, "USD")).toBe(0.3);
    });
});

describe("calculator rate direction", () => {
    it("multiplies dollars into bolívares at the quoted rate", () => {
        expect(convertAmount(25, "USD", "VES", USD_VES)).toBe(30_000);
    });

    it("divides bolívares back into dollars with the same quote", () => {
        expect(convertAmount(30_000, "VES", "USD", USD_VES)).toBe(25);
    });

    it("rounds a decimal rate once at the destination precision", () => {
        expect(convertAmount(1.15, "USD", "VES", { ...USD_VES, value: 1.1 })).toBe(1.26);
        expect(convertAmount(-1.15, "USD", "VES", { ...USD_VES, value: 1.1 })).toBe(-1.26);
        expect(convertAmount(1.01, "VES", "USD", { ...USD_VES, value: 2 })).toBe(0.5);
        expect(convertAmount(25, "USD", "EUR", USD_VES)).toBeNull();
    });

    it("refuses a zero, negative or non-finite rate instead of returning Infinity", () => {
        expect(convertAmount(10, "USD", "VES", { base: "USD", quote: "VES", value: 0 })).toBeNull();
        expect(convertAmount(10, "USD", "VES", { base: "USD", quote: "VES", value: -1200 })).toBeNull();
        expect(convertAmount(10, "USD", "VES", { base: "USD", quote: "VES", value: Number.NaN })).toBeNull();
    });
});

describe("calculator swap", () => {
    it("preserves a bolívar amount even if its dollar equivalent rounds to zero", () => {
        const currencies = { bottom: "VES", top: "USD" };
        expect(convertAmount(1, "VES", "USD", USD_VES)).toBe(0);
        const swapped = swapCalculator("bottom", currencies);
        expect(swapped.currencies[swapped.active]).toBe("VES");
        expect(swapped.currencies.top).toBe("VES");
        expect(swapCalculator(swapped.active, swapped.currencies)).toStrictEqual({ active: "bottom", currencies });
    });
});

describe("calculator amount text", () => {
    it("reads an empty or lone separator as zero", () => {
        expect(parseAmountText("")).toBe(0);
        expect(parseAmountText(".")).toBe(0);
        expect(parseAmountText("-")).toBe(0);
    });

    it("keeps a subtracted negative on screen for the other side to convert", () => {
        expect(amountTextFor(-12.5, "USD")).toBe("-12.5");
        expect(parseAmountText("-12.5")).toBe(-12.5);
    });

    it("drops trailing zeros without losing the currency's precision", () => {
        expect(amountTextFor(25, "USD")).toBe("25");
        expect(amountTextFor(25.5, "USD")).toBe("25.5");
        expect(amountTextFor(0, "USD")).toBe("");
        expect(amountTextFor(1200, "VES")).toBe("1200");
    });
});
