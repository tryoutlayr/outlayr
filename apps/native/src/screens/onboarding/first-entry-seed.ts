import type { LedgerZone } from "@outlayr/money/zoned-calendar";
import { zonedCalendar } from "@outlayr/money/zoned-calendar";
import type { Href } from "expo-router";

import type { ResolvedReceipt } from "@/domain/receipt-scan";
import type { ResolvedVoiceEntry } from "@/domain/voice-entry";

export type FirstEntrySeed = Partial<Record<"amount" | "categoryId" | "date" | "merchant", string>> & {
    source?: "voice";
};

export function firstEntryHref(draft: ResolvedReceipt | ResolvedVoiceEntry, currency: string): Href {
    const params: FirstEntrySeed = {};
    if (draft.income) {
        return { params, pathname: "/onboarding/first-entry" };
    }
    params.date = draft.date.toISOString();
    if ("kind" in draft) {
        params.source = "voice";
    }
    const settledCurrency = "kind" in draft || !draft.currencyUnresolved;
    if (settledCurrency && draft.currency === currency && draft.amount > 0) {
        params.amount = String(draft.amount);
    }
    if (draft.categoryId !== null) {
        params.categoryId = draft.categoryId;
    }
    if (draft.merchant !== "") {
        params.merchant = draft.merchant;
    }
    return { params: { ...params }, pathname: "/onboarding/first-entry" };
}

/** The day a receipt was paid, or null for today: an unreadable or future date counts as today. */
export function seededDay({ date }: FirstEntrySeed, now: Date, zone: LedgerZone): Date | null {
    if (date === undefined) {
        return null;
    }
    const day = new Date(date);
    return day.getTime() < zonedCalendar(zone).startOfDay(now).getTime() ? day : null;
}
