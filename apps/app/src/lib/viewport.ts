import { useMatch } from "@tanstack/react-router";
import { createIsomorphicFn } from "@tanstack/react-start";
import { getCookie, getRequestHeader } from "@tanstack/react-start/server";
import { useSyncExternalStore } from "react";

const COOKIE = "outlayr-vw";
const REM = 16;
const PHONE_GUESS = 390;
const DESKTOP_GUESS = 1440;

/** A width band in rem, as `(width >= atLeast) and (width < below)`. */
export interface ViewportBand {
    atLeast?: number;
    below?: number;
}

const queryOf = ({ atLeast, below }: ViewportBand) =>
    [atLeast === undefined ? null : `(width >= ${atLeast}rem)`, below === undefined ? null : `(width < ${below}rem)`]
        .filter((part) => part !== null)
        .join(" and ");

const fits = (width: number, { atLeast, below }: ViewportBand) =>
    (atLeast === undefined || width >= atLeast * REM) && (below === undefined || width < below * REM);

/** The width the server lays the first frame out for: what this browser last reported, else a guess from its UA. */
export const currentViewportWidth = createIsomorphicFn()
    .server(() => {
        const saved = Number(getCookie(COOKIE));
        if (Number.isInteger(saved) && saved > 0) {
            return saved;
        }
        const mobile =
            getRequestHeader("sec-ch-ua-mobile") === "?1" ||
            /Mobi|iPhone|Android/.test(getRequestHeader("user-agent") ?? "");
        return mobile ? PHONE_GUESS : DESKTOP_GUESS;
    })
    .client(() => window.innerWidth);

// A browser without the Cookie Store API keeps the server guessing from the UA.
function saveWidth() {
    void window.cookieStore
        ?.set({
            expires: Date.now() + 31_536_000_000,
            name: COOKIE,
            path: "/",
            sameSite: "lax",
            value: String(window.innerWidth),
        })
        .catch(() => undefined);
}

/** Keeps the cookie on the window's width, so the next load renders for it. */
export function rememberViewportWidth() {
    saveWidth();
    // On every resize, not on pagehide: a reload's request goes out before pagehide runs.
    window.addEventListener("resize", saveWidth);
}

const subscriptions = new Map<string, (onChange: () => void) => () => void>();

function subscriptionFor(query: string) {
    let subscribe = subscriptions.get(query);
    if (!subscribe) {
        subscribe = (onChange) => {
            const list = window.matchMedia(query);
            list.addEventListener("change", onChange);
            return () => list.removeEventListener("change", onChange);
        };
        subscriptions.set(query, subscribe);
    }
    return subscribe;
}

/**
 * Whether the viewport is inside `band`. Hydration answers for the width the server rendered at, so a layout
 * picked here lands in the HTML instead of swapping in after the first frame.
 */
export function useViewport(band: ViewportBand) {
    const rendered = useMatch({
        from: "/_account/_app",
        select: (match) => match.loaderData?.viewportWidth,
        shouldThrow: false,
    });
    const query = queryOf(band);
    return useSyncExternalStore(
        subscriptionFor(query),
        () => window.matchMedia(query).matches,
        () => fits(rendered ?? DESKTOP_GUESS, band)
    );
}
