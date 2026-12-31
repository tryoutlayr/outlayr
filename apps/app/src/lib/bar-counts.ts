import { useMirror } from "@outlayr/shared/lifecycle";
import { useMatch } from "@tanstack/react-router";
import { createIsomorphicFn } from "@tanstack/react-start";
import { getCookie } from "@tanstack/react-start/server";

const COOKIE = "outlayr-bar";

interface BarCounts {
    due: number;
    review: number;
}

/** What the bar last counted in this ledger. The part of it the server reads is too small to count from. */
export const savedBarCounts = createIsomorphicFn()
    .server((ledger: string | undefined): BarCounts | null => {
        const [of, review, due] = (getCookie(COOKIE) ?? "").split(".");
        const saved = { due: Number(due), review: Number(review) };
        return of === ledger && Number.isInteger(saved.due) && Number.isInteger(saved.review) ? saved : null;
    })
    .client((_ledger: string | undefined): BarCounts | null => null);

/** The counts, or the last ones until the whole ledger is here, so nothing in the bar moves when they arrive. */
export function useBarCounts(review: number | null, due: number | null): BarCounts {
    const page = useMatch({
        from: "/_account/_app",
        select: ({ loaderData }) => ({
            ledger: loaderData?.profileId ?? loaderData?.userId,
            saved: loaderData?.barCounts,
        }),
        shouldThrow: false,
    });
    useMirror([page?.ledger, review, due], () => {
        if (page?.ledger && review !== null && due !== null) {
            void window.cookieStore
                ?.set({
                    expires: Date.now() + 31_536_000_000,
                    name: COOKIE,
                    path: "/",
                    sameSite: "lax",
                    value: `${page.ledger}.${review}.${due}`,
                })
                .catch(() => undefined);
        }
    });
    return { due: due ?? page?.saved?.due ?? 0, review: review ?? page?.saved?.review ?? 0 };
}
