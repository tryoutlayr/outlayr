import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useLoaderData } from "@tanstack/react-router";
import { Suspense, lazy, useState } from "react";
import type { ReactNode } from "react";

import { cacheProductNewsChoice, countryCodeOf, productNewsQuery, saveProductNews } from "@/lib/product-news";
import type { ProductNewsChoice } from "@/lib/product-news";

const ProductNewsReady = lazy(async () => {
    const { ProductNewsReady: ready } = await import("./product-news-ready");
    return { default: ready };
});

export function SignupProductNewsGate({
    checked,
    children,
    fallback = null,
}: {
    checked: boolean;
    children: ReactNode;
    fallback?: ReactNode;
}) {
    const query = useQuery({ ...productNewsQuery, enabled: checked });
    const queryClient = useQueryClient();
    const { country } = useLoaderData({ from: "__root__" });
    const [opened, setOpened] = useState(false);
    const news = query.data;
    if (
        opened ||
        !checked ||
        news === undefined ||
        !news.available ||
        news.prompt !== "signup" ||
        news.email === null
    ) {
        return children;
    }
    const open = (choice: ProductNewsChoice) => {
        setOpened(true);
        void saveProductNews({ choice, countryCode: countryCodeOf(country), source: "signup" })
            .then(() => {
                cacheProductNewsChoice(queryClient, choice);
            })
            .catch(() => undefined);
    };
    return (
        <Suspense fallback={fallback}>
            <ProductNewsReady email={news.email} onOpen={open} />
        </Suspense>
    );
}
