import { useMirror } from "@outlayr/shared/lifecycle";
import { useMatch } from "@tanstack/react-router";
import { createIsomorphicFn } from "@tanstack/react-start";
import { getCookie, getRequestHeaders } from "@tanstack/react-start/server";

import { barTag } from "./bar-counts.server";

const COOKIE = "outlayr-bar";
const KEPT_MS = 30 * 86_400_000;

interface BarCounts {
    due: number;
    review: number;
}

interface SavedCounts {
    counts: BarCounts | null;
    tag: string;
}

/** What the bar last counted in this ledger. The part of it the server reads is too small to count from. */
export const savedBarCounts = createIsomorphicFn()
    .server((token: string, ledger: string | undefined): SavedCounts | null => {
        if (ledger === undefined) {
            return null;
        }
        const tag = barTag(new Headers(getRequestHeaders()), token, ledger);
        const [of, review = "", due = ""] = (getCookie(COOKIE) ?? "").split(".");
        const known = of === tag && /^\d{1,6}$/.test(review) && /^\d{1,6}$/.test(due);
        return { counts: known ? { due: Number(due), review: Number(review) } : null, tag };
    })
    .client((_token: string, _ledger: string | undefined): SavedCounts | null => null);

export function forgetBarCounts() {
    void window.cookieStore?.delete({ name: COOKIE, path: "/" }).catch(() => undefined);
}

/** The counts, or the last ones until the whole ledger is here, so nothing in the bar moves when they arrive. */
export function useBarCounts(review: number | null, due: number | null): BarCounts {
    const saved = useMatch({
        from: "/_account/_app",
        select: (match) => match.loaderData?.barCounts,
        shouldThrow: false,
    });
    const tag = saved?.tag;
    useMirror([tag, review, due], () => {
        if (tag && review !== null && due !== null) {
            void window.cookieStore
                ?.set({
                    expires: Date.now() + KEPT_MS,
                    name: COOKIE,
                    path: "/",
                    sameSite: "strict",
                    value: `${tag}.${review}.${due}`,
                })
                .catch(() => undefined);
        }
    });
    return { due: due ?? saved?.counts?.due ?? 0, review: review ?? saved?.counts?.review ?? 0 };
}
