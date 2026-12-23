import { convexQuery } from "@convex-dev/react-query";
import { api } from "@outlayr/backend/convex/_generated/api";
import type { QueryClient } from "@tanstack/react-query";
import type { ConvexHttpClient } from "convex/browser";
import type { FunctionReturnType } from "convex/server";

import { convexClient } from "./convex";

const FOR_THE_SESSION = Number.POSITIVE_INFINITY;
const PRODUCT_NEWS_QUERY_WAIT_MS = 1500;
const COUNTRY_CODE = /^[A-Za-z]{2}$/u;

export const productNewsQuery = {
    ...convexQuery(api.mail.productNews, {}),
    gcTime: FOR_THE_SESSION,
    retry: false,
};

export type ProductNews = FunctionReturnType<typeof api.mail.productNews>;
export type ProductNewsChoice = "yes" | "no";
export type ProductNewsSource = "signup" | "settings";

export interface SetProductNewsInput {
    choice: ProductNewsChoice;
    countryCode: string | null;
    source: ProductNewsSource;
}

const within = async <A>(promise: Promise<A>, ms: number): Promise<A> => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
        return await Promise.race([
            promise,
            new Promise<never>((_resolve, reject) => {
                timer = setTimeout(() => reject(new Error("Product news timed out")), ms);
            }),
        ]);
    } finally {
        if (timer !== undefined) {
            clearTimeout(timer);
        }
    }
};

export const countryCodeOf = (country: string | null | undefined) =>
    country !== null && country !== undefined && COUNTRY_CODE.test(country) ? country : null;

export async function prefetchProductNews(client: QueryClient, convex: ConvexHttpClient) {
    try {
        const data = await within(convex.query(api.mail.productNews, {}), PRODUCT_NEWS_QUERY_WAIT_MS);
        client.setQueryData(productNewsQuery.queryKey, data);
        return true;
    } catch {
        return false;
    }
}

// No timeout: Convex still delivers a queued save on reconnect, after a timeout would have put the switch back.
export function saveProductNews(input: SetProductNewsInput) {
    return convexClient().mutation(api.mail.setProductNews, input);
}

export function cacheProductNewsChoice(client: QueryClient, choice: ProductNewsChoice) {
    client.setQueryData<ProductNews>(productNewsQuery.queryKey, (current) =>
        current === undefined ? current : { ...current, choice }
    );
}
