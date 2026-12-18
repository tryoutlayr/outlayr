import { decimalsFor } from "@outlayr/money/currency";

const NEAR_PERCENT = 90;

/** 90% used or more, compared in the currency's minor units so an exact 90% never misses on float error. */
export function isNear(limit: number, spent: number, currency: string) {
    const scale = 10 ** decimalsFor(currency);
    const cap = Math.round(limit * scale);
    return cap > 0 && Math.round(spent * scale) * 100 >= cap * NEAR_PERCENT;
}
