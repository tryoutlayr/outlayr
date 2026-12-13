import { useMatches } from "@tanstack/react-router";
import { useSyncExternalStore } from "react";

const WIDE = "(min-width: 1024px)";

function subscribe(onChange: () => void) {
    const query = window.matchMedia(WIDE);
    query.addEventListener("change", onChange);
    return () => query.removeEventListener("change", onChange);
}

export function useWide() {
    return useSyncExternalStore(
        subscribe,
        () => window.matchMedia(WIDE).matches,
        () => true
    );
}

// 80rem, the width the docked aside hides below (`max-xl`), so the two always agree.
const DOCKED = "(min-width: 80rem)";

function subscribeDocked(onChange: () => void) {
    const query = window.matchMedia(DOCKED);
    query.addEventListener("change", onChange);
    return () => query.removeEventListener("change", onChange);
}

/** The live answer, for a callback that runs during hydration, while `useDocked` still holds the server's. */
export const dockedNow = () => window.matchMedia(DOCKED).matches;

/** Where an entry opens beside the list instead of over it. */
export function useDocked() {
    return useSyncExternalStore(subscribeDocked, dockedNow, () => true);
}

// 90rem: below it the findings panel covers the list instead of sitting beside it.
const INSIGHTS_DOCKED = "(min-width: 90rem)";

function subscribeInsightsDocked(onChange: () => void) {
    const query = window.matchMedia(INSIGHTS_DOCKED);
    query.addEventListener("change", onChange);
    return () => query.removeEventListener("change", onChange);
}

/** Where the findings panel opens beside the list instead of over it. */
export function useInsightsDocked() {
    return useSyncExternalStore(
        subscribeInsightsDocked,
        () => window.matchMedia(INSIGHTS_DOCKED).matches,
        () => true
    );
}

const PHONE = "(max-width: 767px)";

function subscribePhone(onChange: () => void) {
    const query = window.matchMedia(PHONE);
    query.addEventListener("change", onChange);
    return () => query.removeEventListener("change", onChange);
}

/** Phones group the analytical tabs into one overview. Reports keeps its own route and search state. */
export function useInsightsLayout() {
    // The URL can advance before Reports and Breakdown have the active match their search hooks read.
    const tab = useMatches({ select: (matches) => matches.at(-1)?.pathname.split("/")[2] ?? "" });
    const phone = useSyncExternalStore(
        subscribePhone,
        () => window.matchMedia(PHONE).matches,
        () => false
    );
    return { aggregate: phone && tab !== "reports", phone, tab };
}
