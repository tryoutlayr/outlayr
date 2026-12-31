import { daysBetween } from "@/lib/ledger";

interface Span {
    from: string;
    to: string;
}

/**
 * Share of a budget's window used up through today, counting today. Null when today is outside the window, or outside
 * the period on screen: a past month's spending has no Today, even under a limit that runs all year.
 */
export function todayShareOf(window: Span, today: string, shown: Span = window) {
    if ([window, shown].some(({ from, to }) => today < from || today > to)) {
        return null;
    }
    return (daysBetween(window.from, today) + 1) / (daysBetween(window.from, window.to) + 1);
}

/** Share of the limit spent, past 1 when over. Refunds stop at zero, and any spending uses up a limit of zero. */
export function usedShareOf(limit: number, spent: number) {
    if (limit > 0) {
        return Math.max(0, spent) / limit;
    }
    return spent > 0 ? 1 : 0;
}
