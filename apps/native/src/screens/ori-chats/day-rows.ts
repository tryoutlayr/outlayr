import { zonedCalendar } from "@outlayr/money/zoned-calendar";
import type { LedgerZone } from "@outlayr/money/zoned-calendar";

import type { OriChat } from "@/hooks/use-ori-chats";

export type DayRow =
    | { readonly kind: "chat"; readonly key: string; readonly chat: OriChat }
    | { readonly kind: "day"; readonly key: string; readonly dayMs: number };

/** `chats` arrive newest first, so each day is one run of them. */
export function dayRows(chats: readonly OriChat[], zone: LedgerZone): DayRow[] {
    const { startOfLocalDay } = zonedCalendar(zone);
    const rows: DayRow[] = [];
    let day: number | null = null;
    for (const chat of chats) {
        const dayMs = startOfLocalDay(chat.lastActiveAt);
        if (dayMs !== day) {
            day = dayMs;
            rows.push({ dayMs, key: `day:${dayMs}`, kind: "day" });
        }
        rows.push({ chat, key: chat.threadId, kind: "chat" });
    }
    return rows;
}
