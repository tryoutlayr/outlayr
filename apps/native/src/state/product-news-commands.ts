import { api } from "@outlayr/backend/convex/_generated/api";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";

import { PRODUCT_NEWS_TIMEOUT_MS } from "@/domain/product-news";
import type { ProductNewsChoice, ProductNewsSource } from "@/domain/product-news";
import { cloudMutation } from "@/lib/convex";

import { createCommand } from "./atom-command";

export interface SetProductNewsInput {
    readonly choice: Exclude<ProductNewsChoice, "unanswered">;
    readonly countryCode: string | null;
    readonly source: ProductNewsSource;
}

export const setProductNewsCommand = createCommand({
    execute: (input: SetProductNewsInput) =>
        cloudMutation(api.mail.setProductNews, input).pipe(
            Effect.timeoutOption(Duration.millis(PRODUCT_NEWS_TIMEOUT_MS)),
            Effect.asVoid
        ),
    label: "product-news:set",
});
