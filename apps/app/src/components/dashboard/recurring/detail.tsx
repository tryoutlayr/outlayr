import { RECURRING_TYPE } from "@outlayr/money/recurrence";
import { useContext } from "react";
import type { ReactNode } from "react";
import { useIntlayer, useLocale } from "react-intlayer";

import { useDateFormat } from "@/components/dashboard/home/format";
import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { LedgerSettingsContext, useDisplayFormat } from "@/lib/ledger-settings";
import { lastPriceChange, nextCharges, perYearOf } from "@/lib/recurring";
import type { HistoryEntry, MonthEvent, RecurringModel, Schedule } from "@/lib/recurring";
import { cn } from "@/lib/utils";

import { eventFigure, heldSince } from "./model";
import { ORDINAL, ORDINALS, useAccountName, useCategoryLook, useDay, useRepeatText } from "./parts";

const APPROX = "≈";
const DAY_MS = 86_400_000;

export const lateDays = (day: string, today: string) => Math.round((Date.parse(today) - Date.parse(day)) / DAY_MS);

const ordinalOf = (day: number, locale: string) =>
    locale === "en" ? `${day}${ORDINAL.get(ORDINALS.select(day)) ?? "th"}` : String(day);

export function useScheduleMoney() {
    const { ledger } = useDashboard();
    const { money } = useDisplayFormat();
    const currencyOf = (schedule: Schedule) => schedule.seed.currency ?? ledger.currency;
    return {
        approx: (schedule: Schedule, sign: "always" | "auto" = "auto") =>
            currencyOf(schedule) === ledger.currency || schedule.unvalued
                ? null
                : `${APPROX} ${money(schedule.worth, ledger.currency, sign)}`,
        ledger: (amount: number, sign: "always" | "auto" = "auto") => money(amount, ledger.currency, sign),
        original: (schedule: Schedule, sign: "always" | "auto" = "auto") =>
            money(schedule.seed.amount, currencyOf(schedule), sign),
    };
}

export function ScheduleAmount({ className, schedule }: { className?: string; schedule: Schedule }) {
    const cash = useScheduleMoney();
    const { accent } = useContext(LedgerSettingsContext);
    const sign = schedule.seed.income ? "always" : "auto";
    const approx = cash.approx(schedule, sign);
    return (
        <span
            className={cn(
                "dash-figure inline-flex flex-col items-end whitespace-nowrap",
                schedule.seed.income && (accent.key === "pine" ? "text-app-ink font-semibold" : "text-app-income"),
                className
            )}
        >
            <span>{cash.original(schedule, sign)}</span>
            {approx === null ? null : (
                <span className="text-muted-foreground text-app-caption font-normal">{approx}</span>
            )}
        </span>
    );
}

export function EventAmount({ className, event }: { className?: string; event: MonthEvent }) {
    const cash = useScheduleMoney();
    const { accent } = useContext(LedgerSettingsContext);
    const { schedule } = event;
    const figure = eventFigure(event);
    if (figure.currency !== "ledger") {
        return <ScheduleAmount className={className} schedule={schedule} />;
    }
    const { income } = schedule.seed;
    return (
        <span
            className={cn(
                "dash-figure inline-flex flex-col items-end whitespace-nowrap",
                income && (accent.key === "pine" ? "text-app-ink font-semibold" : "text-app-income"),
                className
            )}
        >
            <span>{cash.ledger(figure.amount, income ? "always" : "auto")}</span>
        </span>
    );
}

export function useRepeatLabel() {
    const repeat = useRepeatText();
    const days = useDay();
    const { locale } = useLocale();
    return (schedule: Schedule) => {
        const { chain } = schedule;
        const short = repeat.short(chain.type, chain.every);
        if (chain.type === RECURRING_TYPE.monthly) {
            return `${short} · ${ordinalOf(chain.anchor, locale)}`;
        }
        if (chain.type === RECURRING_TYPE.weekly) {
            return `${short} · ${days.weekday(schedule.startDay)}`;
        }
        return short;
    };
}

export function useScheduleSubtitle() {
    const copy = useIntlayer("dashboard-recurring");
    const { ledger } = useDashboard();
    const date = useDateFormat();
    const repeat = useRepeatText();
    return (schedule: Schedule, model: RecurringModel) => {
        const history = model.history.get(schedule.id) ?? [];
        if (schedule.state === "stopped") {
            return copy.detail.stopped({ date: date.full(heldSince(model, schedule)) }).value;
        }
        if (schedule.state === "paused") {
            const resumes = schedule.pause?.resumes;
            return resumes
                ? copy.detail.pausedResumes({ date: date.full(resumes) }).value
                : copy.detail.pausedOpen.value;
        }
        if (schedule.due.some((charge) => charge.day === ledger.today)) {
            return copy.detail.dueToday({ date: date.full(ledger.today) }).value;
        }
        const missed = schedule.due.at(-1);
        if (missed) {
            return copy.detail.overdue({ date: date.full(missed.day) }).value;
        }
        if (schedule.next) {
            if (history.length === 0) {
                return copy.detail.firstPayment({ date: date.full(schedule.next.day) }).value;
            }
            return copy.detail.periodic({
                date: date.full(schedule.next.day),
                repeats: repeat.short(schedule.chain.type, schedule.chain.every),
            }).value;
        }
        return repeat.short(schedule.chain.type, schedule.chain.every);
    };
}

export interface HistoryGroup {
    count: number;
    from: string;
    to: string;
    /** The charge's own amount and currency, when no rate converts it. */
    own: { amount: number; currency: string } | null;
    worth: number;
}

const SAME_PRICE = 0.005;

export function groupHistory(entries: readonly HistoryEntry[]) {
    const sorted = entries.toSorted((a, b) => b.at - a.at);
    const groups: HistoryGroup[] = [];
    for (const entry of sorted) {
        const last = groups.at(-1);
        const own = entry.unvalued ? { amount: entry.amount, currency: entry.currency } : null;
        const samePrice =
            last?.own && own
                ? last.own.currency === own.currency && Math.abs(last.own.amount - own.amount) < SAME_PRICE
                : last?.own === own && Math.abs(last.worth - entry.worth) < SAME_PRICE;
        if (last && samePrice) {
            last.count += 1;
            last.from = entry.day;
        } else {
            groups.push({ count: 1, from: entry.day, own, to: entry.day, worth: entry.worth });
        }
    }
    return { groups, sorted, total: sorted.reduce((sum, entry) => sum + entry.worth, 0) };
}

function DetailRow({ children, label }: { children: ReactNode; label: ReactNode }) {
    return (
        <div className="text-app-label border-app-rule flex min-h-11 items-center justify-between gap-3 border-b py-2.5">
            <span className="text-muted-foreground min-w-0">{label}</span>
            <span className="min-w-0 text-end wrap-anywhere">{children}</span>
        </div>
    );
}

export function DetailFacts({ schedule }: { schedule: Schedule }) {
    const copy = useIntlayer("dashboard-recurring");
    const { test } = useIntlayer("dashboard-rules");
    const date = useDateFormat();
    const accountName = useAccountName();
    const categoryLook = useCategoryLook();
    const repeatLabel = useRepeatLabel();
    const cash = useScheduleMoney();
    const category = categoryLook(schedule.seed.categoryId);
    const { chain, pause, seed } = schedule;
    const rows: { key: string; label: ReactNode; value: ReactNode }[] = [];
    if (seed.accountId !== null) {
        rows.push({ key: "account", label: copy.fields.account, value: accountName(seed.accountId) });
    }
    rows.push(
        {
            key: "category",
            label: copy.fields.category,
            value: category ? category.name : <span className="text-muted-foreground">{test.noCategory}</span>,
        },
        { key: "repeats", label: copy.fields.repeats, value: repeatLabel(schedule) }
    );
    if (schedule.state === "active") {
        rows.push({
            key: "ending",
            label: copy.fields.ending,
            value: chain.endDay === null ? copy.form.never.value : date.full(chain.endDay),
        });
        if (Math.abs(schedule.perMonth - schedule.worth) >= SAME_PRICE) {
            rows.push({
                key: "perMonth",
                label: copy.fields.perMonth,
                value: <span className="dash-figure">{cash.ledger(schedule.perMonth)}</span>,
            });
        }
    } else if (schedule.state === "paused") {
        rows.push(
            {
                key: "pausedSince",
                label: copy.fields.pausedSince,
                value: pause?.since ? date.full(pause.since) : "",
            },
            {
                key: "resumes",
                label: copy.fields.resumes,
                value: pause?.resumes ? date.full(pause.resumes) : copy.paused.whenIResume.value,
            }
        );
    } else {
        rows.push({
            key: "nextCharge",
            label: copy.fields.nextCharge,
            value: copy.detail.none.value,
        });
    }
    return (
        <div className="min-w-0">
            {rows.map((row) => (
                <DetailRow key={row.key} label={row.label}>
                    {row.value}
                </DetailRow>
            ))}
        </div>
    );
}

export function HistoryRows({
    compact = false,
    entries,
    income,
}: {
    compact?: boolean;
    entries: readonly HistoryEntry[];
    income: boolean;
}) {
    const copy = useIntlayer("dashboard-recurring");
    const { ledger } = useDashboard();
    const days = useDay();
    const { money } = useDisplayFormat();
    const cash = useScheduleMoney();
    const { groups, sorted, total } = groupHistory(entries);
    if (sorted.length === 0) {
        return <p className="text-muted-foreground text-app-label mt-2 border-b py-3">{copy.detail.noHistory}</p>;
    }
    const sign = income ? "always" : "auto";
    const monthRange = (from: string, to: string) => {
        const fromMonth = from.slice(0, 7);
        const toMonth = to.slice(0, 7);
        const fromText = days.monthShort(fromMonth, ledger.today);
        if (fromMonth === toMonth) {
            return fromText;
        }
        return copy.detail.range({ from: fromText, to: days.monthShort(toMonth, ledger.today) }).value;
    };
    const change = compact ? null : lastPriceChange(sorted);
    let totalLabel: ReactNode;
    if (groups.length === 1) {
        totalLabel = copy.footer.total;
    } else if (sorted.length === 1) {
        totalLabel = copy.detail.paymentsOne.value;
    } else {
        totalLabel = copy.detail.payments({ count: String(sorted.length) }).value;
    }
    return (
        <div className="min-w-0">
            {groups.map((group, index) => {
                const count =
                    group.count === 1
                        ? copy.detail.paymentsOne.value
                        : copy.detail.payments({ count: String(group.count) }).value;
                return (
                    <div
                        className="text-app-label border-app-rule flex min-h-10 items-center justify-between gap-3 border-b py-2.5"
                        key={`${group.from}:${group.to}:${index}`}
                    >
                        <span className="text-muted-foreground min-w-0 wrap-anywhere">
                            {monthRange(group.from, group.to)} · {count}
                        </span>
                        <span className="dash-figure shrink-0 whitespace-nowrap">
                            {
                                copy.detail.each({
                                    amount: group.own
                                        ? money(group.own.amount, group.own.currency, sign)
                                        : cash.ledger(group.worth, sign),
                                }).value
                            }
                        </span>
                    </div>
                );
            })}
            <div className="text-app-label border-app-rule flex min-h-10 items-center justify-between gap-3 border-b py-2.5">
                <span className="text-muted-foreground">{totalLabel}</span>
                <span className="dash-figure shrink-0 whitespace-nowrap">{cash.ledger(total, sign)}</span>
            </div>
            {change === null ? null : (
                <div className="text-app-label border-app-rule flex min-h-10 items-center justify-between gap-3 border-b py-2.5">
                    <span className="text-muted-foreground min-w-0 wrap-anywhere">
                        {copy.detail.priceChange({ date: days.day(change.latest.day, ledger.today) }).value}
                    </span>
                    <span className="dash-figure shrink-0 whitespace-nowrap">
                        {money(change.change, change.currency, "always")}
                    </span>
                </div>
            )}
        </div>
    );
}

export function NextCharges({
    className = "mt-5",
    count = 3,
    schedule,
}: {
    className?: string;
    count?: number;
    schedule: Schedule;
}) {
    const copy = useIntlayer("dashboard-recurring");
    const { ledger } = useDashboard();
    const date = useDateFormat();
    const cash = useScheduleMoney();
    const charges = schedule.state === "active" ? nextCharges(schedule, ledger, count) : [];
    if (charges.length === 0) {
        return null;
    }
    const perYear = perYearOf(schedule.worth, schedule.chain.type, schedule.chain.every);
    return (
        <section className={cn("min-w-0", className)}>
            <div className="flex items-baseline justify-between gap-3">
                <h3 className="text-app-title min-w-0 font-semibold">{copy.fields.nextCharges}</h3>
                <span className="dash-figure text-app-label shrink-0">
                    {copy.detail.perYearShort({ amount: cash.ledger(perYear) }).value}
                </span>
            </div>
            <div className="mt-1">
                {charges.map((charge) => (
                    <div
                        className="text-app-label border-app-rule flex min-h-10 items-center justify-between gap-3 border-b py-2.5"
                        key={charge.at}
                    >
                        <span className="min-w-0">{date.full(charge.day)}</span>
                        <span className="dash-figure shrink-0 whitespace-nowrap">
                            {schedule.unvalued ? cash.original(schedule) : cash.ledger(schedule.worth)}
                        </span>
                    </div>
                ))}
            </div>
        </section>
    );
}
