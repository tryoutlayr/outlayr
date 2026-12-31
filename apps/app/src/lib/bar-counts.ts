import { useMirror } from "@outlayr/shared/lifecycle";
import { useMatch } from "@tanstack/react-router";
import { createIsomorphicFn } from "@tanstack/react-start";
import { getCookie, getRequestHeaders } from "@tanstack/react-start/server";

import { barTag } from "./bar-counts.server";

/** One cookie a ledger, so going to a profile and back finds both. */
const COOKIE = "outlayr-bar-";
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
        const saved = /^(\d{1,6})\.(\d{1,6})$/.exec(getCookie(COOKIE + tag) ?? "");
        return { counts: saved ? { due: Number(saved[2]), review: Number(saved[1]) } : null, tag };
    })
    .client((_token: string, _ledger: string | undefined): SavedCounts | null => null);

let forgotten = false;

/**
 * For a sign-out, an erase or leaving a profile. This page saves no more, or a count that lands late would bring
 * them back.
 */
export async function forgetBarCounts() {
    forgotten = true;
    try {
        const saved = (await window.cookieStore?.getAll()) ?? [];
        await Promise.all(
            saved.flatMap(({ name }) =>
                name?.startsWith(COOKIE) ? [window.cookieStore.delete({ name, path: "/" })] : []
            )
        );
    } catch {
        // A browser that refuses its cookies kept none.
    }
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
        if (tag && review !== null && due !== null && !forgotten) {
            void window.cookieStore
                ?.set({
                    expires: Date.now() + KEPT_MS,
                    name: COOKIE + tag,
                    path: "/",
                    sameSite: "strict",
                    value: `${review}.${due}`,
                })
                .catch(() => undefined);
        }
    });
    return { due: due ?? saved?.counts?.due ?? 0, review: review ?? saved?.counts?.review ?? 0 };
}
