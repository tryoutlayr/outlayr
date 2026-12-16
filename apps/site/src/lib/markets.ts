import { hasKey } from "./has-key";
import type { RATE_MARKETS, RateSlug } from "./rates";

export type MarketRates = {
    readonly [Slug in RateSlug]: {
        readonly kinds: readonly (typeof RATE_MARKETS)[Slug]["kinds"][number]["kind"][];
        readonly slug: Slug;
    };
}[RateSlug];

export interface Market {
    readonly cast: string;
    readonly prices?: true;
    readonly rates?: MarketRates;
}

const MARKETS = {
    argentina: { cast: "AR", rates: { kinds: ["blue", "oficial", "mep", "tarjeta"], slug: "dolar-hoy-argentina" } },
    colombia: { cast: "CO" },
    mexico: { cast: "MX", prices: true },
    venezuela: { cast: "VE", rates: { kinds: ["bcv", "bcvEur", "paralelo"], slug: "dolar-bcv-hoy" } },
} as const satisfies Record<string, Market>;

export function marketFor(slug: string): Market | null {
    return hasKey(MARKETS, slug) ? MARKETS[slug] : null;
}
