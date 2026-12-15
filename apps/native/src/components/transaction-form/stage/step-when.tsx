import { zonedCalendar } from "@outlayr/money/zoned-calendar";
import type { LedgerZone } from "@outlayr/money/zoned-calendar";

import { formatChargeDate, formatSentenceDate, formatWeekdayDay } from "@/domain/dates";
import { whenDay } from "@/domain/transaction-form-labels";
import { useLanguage, useTranslation } from "@/i18n/context";

import { StageOptionRow } from "./stage-options";
import type { StageOptionItem } from "./stage-options";

type WhenOptionId = "chosen" | "pick" | `day-${number}`;

const DAYS_OFFERED = 7;

const NAMED_DAYS = ["transaction.sentence.when.today", "transaction.sentence.when.yesterday"] as const;

/** Naming a day keeps the clock time the entry already carries. */
function atSameTime(day: Date, source: Date, zone: LedgerZone): Date {
    const calendar = zonedCalendar(zone);
    if (zone.timeZone !== null) {
        const { year, month, date } = calendar.parts(day.getTime());
        const { hours, minutes } = calendar.parts(source.getTime());
        const next = calendar.at(year, month, date, hours, minutes);
        return new Date(next.getTime() + source.getUTCSeconds() * 1000 + source.getUTCMilliseconds());
    }
    const next = calendar.startOfDay(day);
    next.setHours(source.getHours(), source.getMinutes(), source.getSeconds(), source.getMilliseconds());
    return next;
}

interface StepWhenProps {
    zone: LedgerZone;
    date: Date;
    /** Names today; the host already holds a clock, and a test pins it. */
    now: Date;
    /** Opens the host's date picker; the stage has no calendar of its own. */
    onPick: () => void;
    onSelect: (date: Date) => void;
    /**
     * Defaults to the form's "Date" field label; a host with a better key passes it here
     * rather than this file minting copy.
     */
    pickLabel?: string;
    daysOffered?: number;
}

export function StepWhen({ date, daysOffered = DAYS_OFFERED, now, onPick, onSelect, pickLabel, zone }: StepWhenProps) {
    const t = useTranslation();
    const { language } = useLanguage();

    const chosen = zonedCalendar(zone).startOfDay(date).getTime();

    const days = Array.from({ length: daysOffered }, (_, back) => {
        const day = whenDay(now, back, zone);
        const named = NAMED_DAYS[back];
        return {
            accessibilityLabel: named ? undefined : formatChargeDate(day, now, language, zone),
            day,
            id: `day-${back}` as const,
            label: named ? t(named) : formatWeekdayDay(day, language, zone),
        };
    });
    const chosenDay = days.find(({ day }) => day.getTime() === chosen);

    const options: StageOptionItem<WhenOptionId>[] = [...days];
    if (!chosenDay) {
        options.push({ id: "chosen", label: formatSentenceDate(date, language, zone) });
    }
    options.push({ id: "pick", label: pickLabel ?? t("transaction.field.date") });

    const pick = (id: WhenOptionId) => {
        const picked = days.find((option) => option.id === id);
        if (picked) {
            // Rebuilding the same day can land on the other side of a DST repeat hour.
            onSelect(picked.day.getTime() === chosen ? date : atSameTime(picked.day, date, zone));
            return;
        }
        onPick();
    };

    return <StageOptionRow onSelect={pick} options={options} selectedId={chosenDay?.id ?? "chosen"} />;
}
