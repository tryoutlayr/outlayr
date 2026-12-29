import { useAtomValue } from "@effect/atom-react/Hooks";

import { useProductNews } from "@/lib/product-news";
import { productNewsShownForAtom } from "@/state/product-news";

/** The product news sheet or its sign-up step is about to open, or is open. */
export function useProductNewsDue(): boolean {
    const productNews = useProductNews();
    const shownFor = useAtomValue(productNewsShownForAtom);
    return productNews.kind === "ready" && productNews.view.prompt !== null && productNews.view.email !== shownFor;
}
