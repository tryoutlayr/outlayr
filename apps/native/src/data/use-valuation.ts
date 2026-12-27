import { isUsdValued } from "@outlayr/money/currency";
import { P2P_QUOTE } from "@outlayr/money/rates";
import { borrowRates, buildRateTable } from "@outlayr/money/valuation";

import type { Database } from "@/db/client";

import { useGlobalCurrency } from "./app-meta";
import { useRatesRead } from "./live-query";
import type { Valuation } from "./valuation-source";
import { p2pRatesQuery, valuationRatesQuery } from "./valuation-source";

const NO_OTHERS: readonly string[] = [];

/** Reactive `loadValuationIn`; keep `also` stable across renders. */
export function useValuationIn(db: Database, code: string, also: readonly string[] = NO_OTHERS): Valuation {
    const quotes = [code, ...also].filter((quote) => !isUsdValued(quote));
    const quoteKey = quotes.join(",");
    const wantsP2p = quotes.includes(P2P_QUOTE);
    const rows = useRatesRead(() => (quotes.length === 0 ? [] : valuationRatesQuery(db, quotes).all()), [db, quoteKey]);
    const p2pRows = useRatesRead(() => (wantsP2p ? p2pRatesQuery(db).all() : []), [db, wantsP2p]);

    return { displayCurrency: code, rates: borrowRates(buildRateTable(rows, p2pRows), also) };
}

export function useValuation(db: Database): Valuation {
    return useValuationIn(db, useGlobalCurrency(db));
}
