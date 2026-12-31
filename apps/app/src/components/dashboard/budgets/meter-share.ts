import { daysBetween } from "@/lib/ledger";

/** Share of a budget's window used up through today, counting today; null when today is outside it. */
export function todayShareOf(from: string, to: string, today: string) {
    if (today < from || today > to) {
        return null;
    }
    return (daysBetween(from, today) + 1) / (daysBetween(from, to) + 1);
}
