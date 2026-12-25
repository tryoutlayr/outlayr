import { MarketRateType } from "@outlayr/money/rates";
import * as Schema from "effect/Schema";

import type exchangeRates from "../_generated/tables/exchangeRates";
import { RateSource } from "./currencies";

type RateRow = typeof exchangeRates.Fields.Type;
const Stamp = Schema.Tuple([Schema.String, RateSource, Schema.Finite]);
const Rate = Schema.Tuple([Schema.Int, Schema.Finite]);
const Pair = Schema.Struct({
    quote: Schema.String,
    rateType: MarketRateType,
    rates: Schema.NonEmptyArray(Rate),
});
const decodeRates = Schema.decodeUnknownSync(
    Schema.fromJsonString(Schema.Struct({ stamps: Schema.NonEmptyArray(Stamp), pairs: Schema.NonEmptyArray(Pair) }))
);

const lossless = (value: number) => Number.isFinite(value) && !Object.is(value, -0);

export function compactRates(rows: readonly RateRow[]) {
    if (!rows.length) {
        return undefined;
    }
    const indices = new Map<string, number>();
    const stamps: (typeof Stamp.Type)[] = [];
    const pairs: { quote: string; rateType: MarketRateType; rates: (typeof Rate.Type)[] }[] = [];
    for (const { date, source, fetchedAt, quote, rateType, rate } of rows) {
        if (!lossless(rate) || !lossless(fetchedAt)) {
            return undefined;
        }
        const key = `${date}:${source}:${fetchedAt}`;
        let index = indices.get(key);
        if (index === undefined) {
            index = stamps.length;
            stamps.push([date, source, fetchedAt]);
            indices.set(key, index);
        }
        // Recent rows arrive by date, so merging nonadjacent pairs would reorder them.
        const last = pairs.at(-1);
        if (last?.quote === quote && last.rateType === rateType) {
            last.rates.push([index, rate]);
        } else {
            pairs.push({ quote, rateType, rates: [[index, rate]] });
        }
    }
    return JSON.stringify({ stamps, pairs });
}

export function expandRates(packed: string): RateRow[] {
    const { stamps, pairs } = decodeRates(packed);
    const rows: RateRow[] = [];
    for (const { quote, rateType, rates } of pairs) {
        for (const [index, rate] of rates) {
            const stamp = stamps[index];
            if (!stamp) {
                throw new Error("Invalid rate stamp index");
            }
            const [date, source, fetchedAt] = stamp;
            rows.push({ date, fetchedAt, quote, rate, rateType, source });
        }
    }
    return rows;
}
