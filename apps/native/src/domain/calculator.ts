import { decimalsFor } from "@outlayr/money/currency";
import { roundMoney } from "@outlayr/money/round";
import { divideHalfEven } from "@outlayr/money/scaled-int";
import * as BigDecimal from "effect/BigDecimal";
import { gcd } from "effect/BigInt";
import * as Option from "effect/Option";

import { AMOUNT_CEILING } from "./numpad";

export type CalculatorSide = "bottom" | "top";

export type CalculatorOperator = "add" | "divide" | "multiply" | "subtract";

export type CalculatorError = "divideByZero" | "notFinite";

export interface CalculatorRateQuote {
    base: string;
    quote: string;
    /** Quote units for one base unit. */
    value: number | string;
}

export interface CalculatorCurrencies {
    bottom: string;
    top: string;
}

export interface SwapResult {
    active: CalculatorSide;
    currencies: CalculatorCurrencies;
}

interface Fraction {
    numerator: bigint;
    denominator: bigint;
}

export interface ArithmeticState {
    accumulator: Fraction | null;
    lastOperand: Fraction | null;
    lastOperator: CalculatorOperator | null;
    pending: CalculatorOperator | null;
    /** The next digit starts a new number instead of appending to the result. */
    replace: boolean;
}

export interface ArithmeticOutcome {
    error: CalculatorError | null;
    state: ArithmeticState;
    /** Set when an operation ran, so the display can show its result. */
    value: number | null;
}

export const INITIAL_ARITHMETIC: ArithmeticState = {
    accumulator: null,
    lastOperand: null,
    lastOperator: null,
    pending: null,
    replace: false,
};

export function otherSide(side: CalculatorSide): CalculatorSide {
    return side === "top" ? "bottom" : "top";
}

export function parseAmountText(text: string): number {
    const trimmed = text.trim();
    if (trimmed === "" || trimmed === "-" || trimmed === "." || trimmed === "-.") {
        return 0;
    }
    const parsed = Number.parseFloat(trimmed);
    return Number.isFinite(parsed) ? parsed : 0;
}

// `numberToNumpad` drops negatives and zero, which a subtraction may legitimately leave on screen.
export function amountTextFor(value: number, code: string): string {
    if (!Number.isFinite(value) || value === 0) {
        return "";
    }
    const decimals = decimalsFor(code);
    const fixed = Math.abs(value).toFixed(decimals);
    const trimmed = decimals === 0 ? fixed : fixed.replace(/0+$/u, "").replace(/\.$/u, "");
    return trimmed === "0" || trimmed === "" ? "" : `${value < 0 ? "-" : ""}${trimmed}`;
}

export function roundToCurrency(value: number, code: string): number {
    if (!Number.isFinite(value)) {
        return Number.NaN;
    }
    const rounded = roundMoney(value, decimalsFor(code));
    return Object.is(rounded, -0) ? 0 : rounded;
}

export function convertAmount(amount: number, from: string, to: string, rate: CalculatorRateQuote): number | null {
    const forward = from === rate.base && to === rate.quote;
    const reverse = from === rate.quote && to === rate.base;
    if (!(forward || reverse) || !Number.isFinite(amount)) {
        return null;
    }
    const factor = BigDecimal.fromString(String(rate.value));
    if (Option.isNone(factor) || !BigDecimal.isPositive(factor.value)) {
        return null;
    }
    const value = calculate(
        fraction(BigDecimal.fromNumberUnsafe(amount)),
        forward ? "multiply" : "divide",
        fraction(factor.value)
    );
    return displayAmount(value, decimalsFor(to));
}

// Preserve the typed side as the source. Converting a rounded result back can lose the entire original amount.
export function swapCalculator(active: CalculatorSide, currencies: CalculatorCurrencies): SwapResult {
    return {
        active: otherSide(active),
        currencies: { bottom: currencies.top, top: currencies.bottom },
    };
}

// A repeating decimal can land on the wrong side of a half-cent tie after a later operation.
function fraction(decimal: BigDecimal.BigDecimal): Fraction {
    const power = 10n ** BigInt(Math.abs(decimal.scale));
    return decimal.scale < 0
        ? { numerator: decimal.value * power, denominator: 1n }
        : { numerator: decimal.value, denominator: power };
}

function calculate(left: Fraction, operator: CalculatorOperator, right: Fraction): Fraction {
    const { numerator: a, denominator: b } = left;
    const { numerator: c, denominator: d } = right;
    switch (operator) {
        case "add": {
            return reduce(a * d + b * c, b * d);
        }
        case "subtract": {
            return reduce(a * d - b * c, b * d);
        }
        case "multiply": {
            return reduce(a * c, b * d);
        }
        default: {
            return reduce(a * d, b * c);
        }
    }
}

function reduce(numerator: bigint, denominator: bigint): Fraction {
    const divisor = gcd(numerator, denominator) * (denominator < 0n ? -1n : 1n);
    return { numerator: numerator / divisor, denominator: denominator / divisor };
}

function displayAmount({ numerator, denominator }: Fraction, scale: number) {
    const minor = divideHalfEven(numerator * 10n ** BigInt(scale), denominator);
    const value = BigDecimal.toNumberUnsafe(BigDecimal.make(minor, scale));
    return Math.abs(value) < AMOUNT_CEILING ? value : null;
}

function entered(value: number) {
    return Number.isFinite(value) ? fraction(BigDecimal.fromNumberUnsafe(value)) : null;
}

function evaluate(
    state: ArithmeticState,
    operator: CalculatorOperator,
    right: Fraction | null,
    pending: CalculatorOperator | null,
    scale: number
): ArithmeticOutcome {
    if (operator === "divide" && right?.numerator === 0n) {
        return { error: "divideByZero", state, value: null };
    }
    if (state.accumulator === null || right === null) {
        return { error: "notFinite", state, value: null };
    }
    const accumulator = calculate(state.accumulator, operator, right);
    // Repeatedly squaring a fraction doubles the denominator’s bit length on each tap.
    const value = accumulator.denominator > 2n ** 4096n ? null : displayAmount(accumulator, scale);
    if (value === null) {
        return { error: "notFinite", state, value: null };
    }
    return {
        error: null,
        state: {
            accumulator,
            lastOperand: pending === null ? right : null,
            lastOperator: pending === null ? operator : null,
            pending,
            replace: true,
        },
        value,
    };
}

/**
 * `18 + 7 +` evaluates 18 + 7 before arming the second plus. Pressing an operator twice only swaps the operator:
 * the current number is the left side, not another operand.
 */
export function pressOperator(
    state: ArithmeticState,
    operator: CalculatorOperator,
    current: number,
    scale = 2
): ArithmeticOutcome {
    if (state.pending !== null && !state.replace) {
        return evaluate(state, state.pending, entered(current), operator, scale);
    }
    if (!Number.isFinite(current)) {
        return { error: "notFinite", state, value: null };
    }
    return {
        error: null,
        state: {
            ...INITIAL_ARITHMETIC,
            accumulator: state.accumulator ?? entered(current),
            pending: operator,
            replace: true,
        },
        value: null,
    };
}

/** `=` repeats its last operation when pressed again, as a pocket calculator does. */
export function pressEquals(state: ArithmeticState, current: number, scale = 2): ArithmeticOutcome {
    if (state.pending !== null) {
        return evaluate(state, state.pending, state.replace ? state.accumulator : entered(current), null, scale);
    }
    if (state.lastOperator !== null && state.lastOperand !== null) {
        return evaluate(state, state.lastOperator, state.lastOperand, null, scale);
    }
    return { error: null, state: { ...state, replace: true }, value: null };
}
