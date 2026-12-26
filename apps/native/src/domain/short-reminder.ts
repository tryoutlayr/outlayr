import { DEVICE_ZONE, zonedCalendar } from "@outlayr/money/zoned-calendar";
import type { LedgerZone } from "@outlayr/money/zoned-calendar";

import { CATALOGS, EN } from "@/i18n/catalog";
import type { Language } from "@/i18n/languages";
import { translate } from "@/i18n/translate";
import type { DatedReminder } from "@/lib/reminders";

import { paymentDay } from "./dates";
import { formatAmount } from "./money";
import type { shortfall } from "./ori-today";
import { SHORT_REMINDER_ID } from "./reminder";
import type { TimeOfDay } from "./reminder";
import type { RunwaySource } from "./runway";
import { reminderDay, reminderFireAt } from "./subscription-reminder";

export interface Shortage extends Pick<NonNullable<ReturnType<typeof shortfall>>, "row" | "payday" | "exact"> {
    currency: string;
    zone: LedgerZone;
}

export function shortFireAt(day: Date, now: Date, time: TimeOfDay, zone = DEVICE_ZONE) {
    for (let lead = 3; lead > 0; lead -= 1) {
        const fireAt = reminderFireAt(day, lead, time, zone);
        if (fireAt > now) {
            return fireAt <= zonedCalendar(DEVICE_ZONE).addDays(now, 7) ? fireAt : null;
        }
    }
    return null;
}

function billKey(source: RunwaySource) {
    switch (source.kind) {
        case "transaction":
        case "transfer": {
            return `${source.kind}:${source.id}`;
        }
        case "cuota": {
            return `cuota:${source.planId}:${source.index}`;
        }
        case "loan": {
            return `loan:${source.accountId}:${source.number}`;
        }
        case "card":
        case "debt": {
            return `${source.kind}:${source.accountId}`;
        }
        default: {
            return source.kind;
        }
    }
}

export function shortIdentity({ row, zone }: Shortage) {
    return { bill: billKey(row.source), day: zonedCalendar(zone).dayKey(row.date.getTime()) };
}

export function shortNotice(
    { row, currency, exact, payday, zone }: Shortage,
    fireAt: Date,
    hideAmounts: boolean,
    language: Language
): DatedReminder {
    const words = { catalog: CATALOGS[language], fallback: EN };
    const due = paymentDay(reminderDay(row.date, zone), fireAt, language);
    const pay = paymentDay(reminderDay(payday, zone), fireAt, language);
    // Other Runway labels can include account names, including both sides of a transfer.
    const name = row.source.kind === "transaction" || row.source.kind === "cuota" ? row.name.trim() : "";
    const titleKey = due.days === 1 ? "today.noticeTomorrow" : "today.noticePayments";
    const title = translate(name ? "today.noticeDue" : titleKey, {
        ...words,
        params: { name, day: due.day, when: language === "en" ? due.day : due.when },
    });
    const amount = formatAmount(-row.balance, currency, true, language) + (exact ? "" : ` ${currency}?`);
    const body = translate(hideAmounts ? "today.noticeHidden" : "today.noticeShort", {
        ...words,
        params: { amount, when: language === "en" ? pay.day : pay.when },
    });
    return { body, data: { open: "short" }, fireAt, id: SHORT_REMINDER_ID, title };
}
