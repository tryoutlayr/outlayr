import { isUsdValued } from "@outlayr/money/currency";
import { parseFavourites } from "@outlayr/money/favourite-currencies";
import { P2P_QUOTE, P2P_RATE_TYPES } from "@outlayr/money/rates";
import type { MarketRateType } from "@outlayr/money/rates";
import { limitQuotes } from "@outlayr/money/valuation";
import * as Effect from "effect/Effect";

import { DatabaseReader } from "../_generated/services";
import accountsTable from "../_generated/tables/accounts";
import appMetaTable from "../_generated/tables/appMeta";
import budgetPlansTable from "../_generated/tables/budgetPlans";
import budgetsTable from "../_generated/tables/budgets";
import exchangeRatesTable from "../_generated/tables/exchangeRates";
import mainBudgetTable from "../_generated/tables/mainBudget";

export const exchangeRatesFor = Effect.fn("Ledger.exchangeRatesFor")(function* exchangeRatesFor(userId: string) {
    const reader = yield* DatabaseReader;
    const setting = (key: string) =>
        reader
            .table(appMetaTable)
            .get("by_user_and_key", userId, key)
            .pipe(Effect.catchTags({ GetByIndexFailure: () => Effect.succeed(null) }));
    const [currency, favourites, accounts, plans, budgets, mainBudget] = yield* Effect.all(
        [
            setting("currency"),
            setting("favouriteCurrencies"),
            reader
                .table(accountsTable)
                .index("by_user_and_seq", (q) => q.eq("userId", userId))
                .collect(),
            reader
                .table(budgetPlansTable)
                .index("by_user_and_seq", (q) => q.eq("userId", userId))
                .collect(),
            reader
                .table(budgetsTable)
                .index("by_user_and_seq", (q) => q.eq("userId", userId))
                .collect(),
            reader
                .table(mainBudgetTable)
                .index("by_user_and_seq", (q) => q.eq("userId", userId))
                .collect(),
        ],
        { concurrency: "unbounded" }
    );
    const quoted = new Set([
        currency?.value ?? "USD",
        ...parseFavourites(favourites?.value ?? null),
        ...accounts.filter((row) => row.deletedAt === null).map((row) => row.currency),
        // A plan stores no USD value, so one set before the main currency changed needs its own rate.
        ...plans.flatMap((row) => (row.deletedAt === null && row.currency !== null ? [row.currency] : [])),
        ...limitQuotes([...budgets, ...mainBudget].filter((row) => row.deletedAt === null)),
    ]);
    const pairs: { quote: string; rateType: MarketRateType }[] = [...quoted]
        .filter((quote) => !isUsdValued(quote))
        .map((quote) => ({ quote, rateType: "official" as const }));
    // Any entry can be in a pegged coin, whatever the accounts hold, so VES always brings its P2P rows.
    if (quoted.has(P2P_QUOTE)) {
        for (const rateType of Object.values(P2P_RATE_TYPES)) {
            pairs.push({ quote: P2P_QUOTE, rateType });
        }
    }
    const rows = yield* Effect.all(
        pairs.map(({ quote, rateType }) =>
            reader
                .table(exchangeRatesTable)
                .index("by_quote_and_rateType_and_date", (q) => q.eq("quote", quote).eq("rateType", rateType))
                .collect()
        ),
        { concurrency: "unbounded" }
    );
    return rows.flat();
});
