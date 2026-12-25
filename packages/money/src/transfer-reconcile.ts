import { roundMoney } from "./round";
import { divideHalfEven } from "./scaled-int";
import { exactDecimalOf } from "./valuation";
import type { ExactDecimal } from "./valuation";

export type FeeSide = "source" | "destination";
export type TransferField = "arrived" | "rate" | "sent" | FeeSide;

/** A fee per side, each in its own account's currency and zero when that side charged nothing. */
export type TransferFees = Readonly<Record<FeeSide, number>>;

export interface TransferValues {
    arrived: number;
    fees: TransferFees;
    rate: number;
    sent: number;
}

export interface TransferLegs {
    fromAmount: number;
    toAmount: number;
}

// Enough for any real per-USD rate, few enough that `97.3 + 2.7` stops being `100.00000000000001`.
const NOISE_DECIMALS = 10;

function finitePositive(value: number): boolean {
    return Number.isFinite(value) && value > 0;
}

function moneyOf(value: ExactDecimal, decimals: number): number | null {
    return value.amount < 0n ? null : roundDecimal(value, decimals);
}

export const NO_FEES: TransferFees = { destination: 0, source: 0 };

// Exact decimal arithmetic: the solve and the gap read the rate's decimal string, so a half-unit tie is a tie in
// integers rather than in whichever double the multiplication landed on.
const TEN = 10n;

function rescale(value: ExactDecimal, scale: number): bigint {
    return value.amount * TEN ** BigInt(scale - value.scale);
}

function addDecimals(left: ExactDecimal, right: ExactDecimal): ExactDecimal {
    const scale = Math.max(left.scale, right.scale);
    return { amount: rescale(left, scale) + rescale(right, scale), scale };
}

function subtractDecimals(left: ExactDecimal, right: ExactDecimal): ExactDecimal {
    const scale = Math.max(left.scale, right.scale);
    return { amount: rescale(left, scale) - rescale(right, scale), scale };
}

function multiplyDecimals(left: ExactDecimal, right: ExactDecimal): ExactDecimal {
    return { amount: left.amount * right.amount, scale: left.scale + right.scale };
}

function fromMinor(units: bigint, scale: number): number {
    return Number(`${units}e-${scale}`);
}

function roundDecimal(value: ExactDecimal, decimals: number): number {
    const shift = decimals - value.scale;
    return shift >= 0
        ? fromMinor(value.amount * TEN ** BigInt(shift), decimals)
        : fromMinor(divideHalfEven(value.amount, TEN ** BigInt(-shift)), decimals);
}

// Callers only reach this with a positive divisor, so the sign and zero guards are not repeated here.
function roundQuotient(numerator: ExactDecimal, denominator: ExactDecimal, decimals: number): number {
    const shift = denominator.scale + decimals - numerator.scale;
    let { amount } = numerator;
    let divisor = denominator.amount;
    if (shift >= 0) {
        amount *= TEN ** BigInt(shift);
    } else {
        divisor *= TEN ** BigInt(-shift);
    }
    return fromMinor(divideHalfEven(amount, divisor), decimals);
}

function allFinite(values: TransferValues): boolean {
    return (
        Number.isFinite(values.arrived) &&
        Number.isFinite(values.fees.destination) &&
        Number.isFinite(values.fees.source) &&
        Number.isFinite(values.rate) &&
        Number.isFinite(values.sent)
    );
}

function convertedPortion(values: TransferValues): ExactDecimal {
    return subtractDecimals(exactDecimalOf(values.sent), exactDecimalOf(values.fees.source));
}

function preFeeArrival(values: TransferValues): ExactDecimal {
    return addDecimals(exactDecimalOf(values.arrived), exactDecimalOf(values.fees.destination));
}

function solveArrived(values: TransferValues, decimals: number): number | null {
    if (!allFinite(values)) {
        return null;
    }
    const expected = subtractDecimals(
        multiplyDecimals(convertedPortion(values), exactDecimalOf(values.rate)),
        exactDecimalOf(values.fees.destination)
    );
    return expected.amount < 0n ? null : roundDecimal(expected, decimals);
}

function solveSent(values: TransferValues, decimals: number): number | null {
    if (!allFinite(values) || !finitePositive(values.rate)) {
        return null;
    }
    const rate = exactDecimalOf(values.rate);
    const need = addDecimals(preFeeArrival(values), multiplyDecimals(exactDecimalOf(values.fees.source), rate));
    return need.amount < 0n ? null : roundQuotient(need, rate, decimals);
}

/** `sent - preFee / rate` as an exact fraction, or null when the rate cannot divide it. */
function sourceNeed(values: TransferValues): readonly [ExactDecimal, ExactDecimal] | null {
    if (!allFinite(values) || !finitePositive(values.rate)) {
        return null;
    }
    const rate = exactDecimalOf(values.rate);
    return [subtractDecimals(multiplyDecimals(exactDecimalOf(values.sent), rate), preFeeArrival(values)), rate];
}

function solveFee(values: TransferValues, side: FeeSide, decimals: number): number | null {
    if (side === "source") {
        const need = sourceNeed(values);
        return need === null || need[0].amount < 0n ? null : roundQuotient(need[0], need[1], decimals);
    }
    if (!allFinite(values) || !finitePositive(values.rate)) {
        return null;
    }
    const needed = subtractDecimals(
        multiplyDecimals(convertedPortion(values), exactDecimalOf(values.rate)),
        exactDecimalOf(values.arrived)
    );
    return needed.amount < 0n ? null : roundDecimal(needed, decimals);
}

function solveRate(values: TransferValues, decimals: number): number | null {
    if (!allFinite(values)) {
        return null;
    }
    const converted = convertedPortion(values);
    const preFee = preFeeArrival(values);
    if (converted.amount <= 0n || preFee.amount <= 0n) {
        return null;
    }
    const rounded = roundQuotient(preFee, converted, decimals);
    return rounded > 0 ? rounded : null;
}

function solveField(values: TransferValues, solveFor: TransferField, decimals: number): number | null {
    switch (solveFor) {
        case "arrived": {
            return solveArrived(values, decimals);
        }
        case "sent": {
            return solveSent(values, decimals);
        }
        case "source":
        case "destination": {
            return solveFee(values, solveFor, decimals);
        }
        default: {
            return solveRate(values, decimals);
        }
    }
}

export function solveTransfer(values: TransferValues, solveFor: TransferField, decimals: number): number | null {
    const solved = solveField(values, solveFor, decimals);
    // The exact quotient can overflow a double on the way back from bigint.
    return solved !== null && Number.isFinite(solved) ? solved : null;
}

export function transferLegs(
    values: TransferValues,
    sourceDecimals: number,
    destinationDecimals: number
): TransferLegs | null {
    if (!allFinite(values)) {
        return null;
    }
    const fromAmount = moneyOf(convertedPortion(values), sourceDecimals);
    const toAmount = moneyOf(preFeeArrival(values), destinationDecimals);
    if (fromAmount === null || toAmount === null || !finitePositive(fromAmount) || !finitePositive(toAmount)) {
        return null;
    }
    return { fromAmount, toAmount };
}

export function savedRate(fromAmount: number, toAmount: number, stored: number | null): number | null {
    if (stored === null || !finitePositive(fromAmount)) {
        return stored;
    }
    const blended = toAmount / fromAmount;
    return roundMoney(blended, NOISE_DECIMALS) === stored ? blended : stored;
}

/** Always in the sender's currency: a loss is read in the money that left, whichever side ends up charging it. */
export function transferGap(values: TransferValues, sourceDecimals: number, arrivalDecimals: number): number {
    const need = sourceNeed(values);
    if (need === null || solveArrived(values, arrivalDecimals) === values.arrived) {
        return 0;
    }
    const rounded = roundQuotient(need[0], need[1], sourceDecimals);
    return roundMoney(rounded - values.fees.source, sourceDecimals) || 0;
}
