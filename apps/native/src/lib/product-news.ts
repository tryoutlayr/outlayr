import { api } from "@outlayr/backend/convex/_generated/api";
import { useQueries } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";

import { PRODUCT_NEWS_TIMEOUT_MS, productNewsVisible } from "@/domain/product-news";

import { cloudRuntime } from "./cloud-runtime";
import { awaitCloudAccount, cloudQuery, useCloudAccount } from "./convex";

export type ProductNewsView = FunctionReturnType<typeof api.mail.productNews>;

export type ProductNewsState =
    | { readonly kind: "loading" }
    | { readonly kind: "hidden" }
    | { readonly kind: "ready"; readonly view: ProductNewsView };

const PRODUCT_NEWS_REQUEST = { productNews: { args: {}, query: api.mail.productNews } };
const NO_REQUEST = {};
const HIDDEN: ProductNewsState = { kind: "hidden" };

function productNewsState(result: ProductNewsView | Error | null | undefined, signedIn: boolean): ProductNewsState {
    if (!signedIn) {
        return HIDDEN;
    }
    if (result === undefined) {
        return { kind: "loading" };
    }
    if (result === null || result instanceof Error || !productNewsVisible(result)) {
        return HIDDEN;
    }
    return { kind: "ready", view: result };
}

function useConvexProductNews(): ProductNewsState {
    const signedIn = useCloudAccount();
    const result: ProductNewsView | Error | null | undefined = useQueries(
        signedIn ? PRODUCT_NEWS_REQUEST : NO_REQUEST
    ).productNews;
    return productNewsState(result, signedIn);
}

export const useProductNews: () => ProductNewsState = cloudRuntime === null ? () => HIDDEN : useConvexProductNews;

/** Keeps a sign-in busy until the server says whether this account should be asked, within a short budget. */
export function waitForProductNewsAfterSignIn(accountId: string): Effect.Effect<void> {
    if (cloudRuntime === null) {
        return Effect.void;
    }
    return awaitCloudAccount(accountId).pipe(
        Effect.andThen(cloudQuery(api.mail.productNews, {})),
        Effect.timeoutOption(Duration.millis(PRODUCT_NEWS_TIMEOUT_MS)),
        Effect.asVoid,
        Effect.orElseSucceed(() => undefined)
    );
}
