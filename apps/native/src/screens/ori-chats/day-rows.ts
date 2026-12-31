import { zonedCalendar } from "@outlayr/money/zoned-calendar";
import type { LedgerZone } from "@outlayr/money/zoned-calendar";

import type { OriChat } from "@/hooks/use-ori-chats";

export type DayRow =
    | { readonly kind: "chat"; readonly key: string; readonly chat: OriChat }
    | { readonly kind: "day"; readonly key: string; readonly dayMs: number };

/** `chats` arrive newest first, so each day is one run of them. */
export function chatDays(chats: readonly OriChat[], zone: LedgerZone) {
    const { startOfLocalDay } = zonedCalendar(zone);
    const days: { chats: OriChat[]; dayMs: number }[] = [];
    for (const chat of chats) {
        const dayMs = startOfLocalDay(chat.lastActiveAt);
        const last = days.at(-1);
        if (last?.dayMs === dayMs) {
            last.chats.push(chat);
        } else {
            days.push({ chats: [chat], dayMs });
        }
    }
    return days;
}

export function dayRows(chats: readonly OriChat[], zone: LedgerZone): DayRow[] {
    return chatDays(chats, zone).flatMap((day): DayRow[] => [
        { dayMs: day.dayMs, key: `day:${day.dayMs}`, kind: "day" },
        ...day.chats.map((chat): DayRow => ({ chat, key: chat.threadId, kind: "chat" })),
    ]);
}
