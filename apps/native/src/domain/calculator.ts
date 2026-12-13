import { decimalsFor } from "@outlayr/money/currency";
import { roundMoney } from "@outlayr/money/round";
import { NO_FEES, solveTransfer } from "@outlayr/money/transfer-reconcile";

import { AMOUNT_CEILING } from "./numpad";

export type CalculatorSide = "bottom" | "top";

export type CalculatorOperator = "add" | "divide" | "multiply" | "subtract";

export type CalculatorError = "divideByZero" | "notFinite";

export interface CalculatorRateQuote {
    base: string;
    quote: string;
    /** Quote units for one base unit. */
    value: number;
}

export interface CalculatorCurrencies {
    bottom: string;
    top: string;
}

export interface SwapResult {
    active: CalculatorSide;
    currencies: CalculatorCurrencies;
}

export interface ArithmeticState {
    accumulator: number | null;
    lastOperand: number | null;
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
    if (!(forward || reverse) || !Number.isFinite(rate.value) || rate.value <= 0) {
        return null;
    }
    // Solve the inverse with the original decimal quote. Rounding its reciprocal first can move a half-cent tie.
    const magnitude = Math.abs(amount);
    const converted = solveTransfer(
        { arrived: magnitude, fees: NO_FEES, rate: rate.value, sent: magnitude },
        forward ? "arrived" : "sent",
        decimalsFor(to)
    );
    if (converted === null || converted >= AMOUNT_CEILING) {
        return null;
    }
    return amount < 0 && converted > 0 ? -converted : converted;
}

interface Evaluation {
    error: CalculatorError | null;
    value: number | null;
}

// Preserve the typed side as the source. Converting a rounded result back can lose the entire original amount.
export function swapCalculator(active: CalculatorSide, currencies: CalculatorCurrencies): SwapResult {
    return {
        active: otherSide(active),
        currencies: { bottom: currencies.top, top: currencies.bottom },
    };
}

function evaluate(left: number, operator: CalculatorOperator, right: number): Evaluation {
    if (operator === "divide" && right === 0) {
        return { error: "divideByZero", value: null };
    }
    let value: number;
    if (operator === "add") {
        value = left + right;
    } else if (operator === "multiply") {
        value = left * right;
    } else if (operator === "subtract") {
        value = left - right;
    } else {
        value = left / right;
    }
    return Math.abs(value) < AMOUNT_CEILING ? { error: null, value } : { error: "notFinite", value: null };
}

/**
 * `18 + 7 +` evaluates 18 + 7 before arming the second plus. Pressing an operator twice only swaps the operator:
 * the current number is the left side, not another operand.
 */
export function pressOperator(
    state: ArithmeticState,
    operator: CalculatorOperator,
    current: number
): ArithmeticOutcome {
    if (state.pending !== null && !state.replace && state.accumulator !== null) {
        const result = evaluate(state.accumulator, state.pending, current);
        if (result.error !== null) {
            return { error: result.error, state, value: null };
        }
        return {
            error: null,
            state: {
                accumulator: result.value,
                lastOperand: null,
                lastOperator: null,
                pending: operator,
                replace: true,
            },
            value: result.value,
        };
    }
    return {
        error: null,
        state: {
            accumulator: state.pending === null ? current : (state.accumulator ?? current),
            lastOperand: null,
            lastOperator: null,
            pending: operator,
            replace: true,
        },
        value: null,
    };
}

/** `=` repeats its last operation when pressed again, as a pocket calculator does. */
export function pressEquals(state: ArithmeticState, current: number): ArithmeticOutcome {
    if (state.pending !== null) {
        const left = state.accumulator ?? current;
        const result = evaluate(left, state.pending, current);
        if (result.error !== null) {
            return { error: result.error, state, value: null };
        }
        return {
            error: null,
            state: {
                accumulator: result.value,
                lastOperand: current,
                lastOperator: state.pending,
                pending: null,
                replace: true,
            },
            value: result.value,
        };
    }
    if (state.lastOperator !== null && state.lastOperand !== null) {
        const result = evaluate(current, state.lastOperator, state.lastOperand);
        if (result.error !== null) {
            return { error: result.error, state, value: null };
        }
        return {
            error: null,
            state: { ...state, accumulator: result.value, replace: true },
            value: result.value,
        };
    }
    return { error: null, state: { ...state, replace: true }, value: null };
}
