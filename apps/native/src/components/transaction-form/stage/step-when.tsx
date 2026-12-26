import { zonedCalendar } from "@outlayr/money/zoned-calendar";
import type { LedgerZone } from "@outlayr/money/zoned-calendar";

import { formatChargeDate, formatSentenceDate, formatWeekdayDay } from "@/domain/dates";
import { sameTimeOnDay } from "@/domain/local-day";
import { whenDay } from "@/domain/transaction-form-labels";
import { useLanguage, useTranslation } from "@/i18n/context";

import { StageOptionRow } from "./stage-options";
import type { StageOptionItem } from "./stage-options";

type WhenOptionId = "chosen" | "pick" | `day-${number}`;

const DAYS_OFFERED = 7;

const NAMED_DAYS = ["transaction.sentence.when.today", "transaction.sentence.when.yesterday"] as const;

interface StepWhenProps {
    zone: LedgerZone;
    date: Date;
    /** Names today; the host already holds a clock, and a test pins it. */
    now: Date;
    /** Opens the host's date picker; the stage has no calendar of its own. */
    onPick: () => void;
    onSelect: (date: Date) => void;
    daysOffered?: number;
}

export function StepWhen({ date, daysOffered = DAYS_OFFERED, now, onPick, onSelect, zone }: StepWhenProps) {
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
    options.push({ id: "pick", label: t("transaction.sentence.when.pick") });

    const pick = (id: WhenOptionId) => {
        const picked = days.find((option) => option.id === id);
        if (picked) {
            // Rebuilding the same day can land on the other side of a DST repeat hour.
            onSelect(picked.day.getTime() === chosen ? date : sameTimeOnDay(picked.day, date, zone));
            return;
        }
        onPick();
    };

    return <StageOptionRow onSelect={pick} options={options} selectedId={chosenDay?.id ?? "chosen"} />;
}
