import CreditCardIcon from "@hugeicons/core-free-icons/CreditCardIcon";
import Notification03Icon from "@hugeicons/core-free-icons/Notification03Icon";
import { HugeiconsIcon } from "@hugeicons/react";
import type { IconSvgElement } from "@hugeicons/react";
import { useContext, useState } from "react";
import type { CSSProperties, ReactNode } from "react";
import { useIntlayer } from "react-intlayer";

import { useCategoryName, useDateFormat, usePeriodTitle } from "@/components/dashboard/home/format";
import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { CategoryGlyph } from "@/components/ledger/category-glyph";
import { LogoMark } from "@/components/logo-mark";
import { ChartSpan } from "@/components/ui/chart-motion";
import { flowMotionFrom } from "@/components/ui/flow-motion";
import { categoryBudgets, kpis, periodInstant, standingAt } from "@/lib/dashboard-series";
import type { CategoryBudget } from "@/lib/dashboard-series";
import { round } from "@/lib/dashboard-series-ledger";
import type { Ledger, LedgerRow } from "@/lib/dashboard-series-ledger";
import { periodKeyOf, periodOf } from "@/lib/dashboard-series-period";
import type { Period } from "@/lib/dashboard-series-period";
import { clockOf } from "@/lib/ledger";
import { useDisplayFormat } from "@/lib/ledger-settings";
import type { OnboardingScreen } from "@/lib/onboarding";
import { cn } from "@/lib/utils";

import { StepMotionContext } from "./chrome";

export type ReminderAnswer = "unset" | number | null;

export interface LedgerDraft {
    amount: number;
    categoryId: string | null;
}

export interface SavedDraft extends LedgerDraft {
    currency: string;
    id: string;
}

const ROWS_SHOWN = 4;
const PERCENT = 100;
const TILE = "rounded-app-sm flex size-7 shrink-0 items-center justify-center";
const ROW = "border-app-rule flex items-center gap-3 border-t py-2.5";

// SAFETY: `--i` is read by the stagger keyframes and is a valid inline custom property.
const styleOf = (index: number): CSSProperties => ({ "--i": index }) as CSSProperties;

/** The budget the spend bar reads: the overall limit when there is one, else the first category limit. */
function budgetMeter(ledger: Ledger, period: Period): CategoryBudget | null {
    const main = ledger.books.mainBudget.find((row) => row.deletedAt === null);
    if (main) {
        return standingAt(ledger, main, null, periodInstant(ledger, period));
    }
    const [first] = categoryBudgets(ledger, period).values();
    return first ?? null;
}

function usePanelData(draft: LedgerDraft | null) {
    const { filters, ledger } = useDashboard();
    const period = periodOf(periodKeyOf(ledger.today, ledger.firstDayOfMonth), ledger.firstDayOfMonth);
    const spent = kpis(ledger, period, { accounts: [] }).spent.value;
    const inPeriod = (row: LedgerRow) => row.day >= period.from && row.day <= period.to;
    const rows = ledger.rows.filter(inPeriod).toSorted((left, right) => right.at - left.at);
    const drafting = draft !== null && (draft.amount > 0 || draft.categoryId !== null);
    return {
        currentKey: filters.currentKey,
        drafting,
        entries: rows.length + (drafting ? 1 : 0),
        ledger,
        meter: budgetMeter(ledger, period),
        period,
        rows,
        spent: round(ledger, spent + (drafting ? draft.amount : 0)),
    };
}

function useCategoryFacts() {
    const { ledger } = useDashboard();
    const categoryName = useCategoryName();
    return (categoryId: string | null) => {
        const row =
            categoryId === null
                ? undefined
                : ledger.books.categories.find((category) => category.localId === categoryId);
        return {
            color: row?.color ?? null,
            emoji: row?.emoji ?? null,
            icon: row?.icon ?? null,
            name: row === undefined ? "" : categoryName({ id: row.localId, name: row.name ?? "" }),
        };
    };
}

function CategoryTile({ color, emoji, icon }: { color: string | null; emoji: string | null; icon: string | null }) {
    return (
        <span
            aria-hidden
            className={TILE}
            style={{
                backgroundColor:
                    color === null
                        ? "var(--color-app-fill)"
                        : `color-mix(in oklab, ${color} 18%, var(--color-app-group))`,
            }}
        >
            {emoji ? (
                <span className="text-app-caption leading-none">{emoji}</span>
            ) : (
                <CategoryGlyph name={icon} size={15} style={{ color: color ?? undefined }} />
            )}
        </span>
    );
}

function GlyphRow({ icon, index, label }: { icon: IconSvgElement; index: number; label: string }) {
    const style = styleOf(index);
    return (
        <div className={`${ROW} app-row-in`} style={style}>
            <span aria-hidden className={`${TILE} bg-app-fill text-app-muted`}>
                <HugeiconsIcon icon={icon} size={15} />
            </span>
            <span className="text-app-label min-w-0 flex-1 font-medium wrap-anywhere">{label}</span>
        </div>
    );
}

function PanelRow({
    amount,
    date,
    income = false,
    index = 0,
    name,
    tile,
}: {
    amount: string;
    date: string;
    income?: boolean;
    index?: number;
    name: string;
    tile: ReactNode;
}) {
    const style = styleOf(index);
    return (
        <div className={`${ROW} app-row-in flex-wrap`} style={style}>
            {tile}
            <span className="min-w-0 flex-1 basis-28">
                <span className="text-app-label block font-medium wrap-anywhere">{name}</span>
                <span className="text-app-caption text-muted-foreground dash-figure block">{date}</span>
            </span>
            <span
                className={`dash-figure text-app-label ml-auto max-w-full wrap-anywhere ${income ? "text-app-income" : "text-app-spend"}`}
            >
                {amount}
            </span>
        </div>
    );
}

function OutlineRow({ index }: { index: number }) {
    const style = styleOf(index);
    return (
        <div aria-hidden className={`${ROW} app-empty-row`} style={style}>
            <span className="border-app-ghost rounded-app-sm size-7 shrink-0 border" />
            <span className="border-app-ghost block h-2 w-2/5 rounded-full border" />
            <span className="border-app-ghost ms-auto block h-2 w-12 rounded-full border" />
        </div>
    );
}

function EmptyRows() {
    const { firstEntry } = useIntlayer("dashboard-onboarding");
    return (
        <>
            <div className={`${ROW} app-row-in`} style={styleOf(0)}>
                <span className="border-app-ghost rounded-app-sm size-7 shrink-0 border border-dashed" />
                <p className="text-app-label text-muted-foreground">{firstEntry.empty}</p>
            </div>
            {Array.from({ length: 3 }, (_row, index) => (
                <OutlineRow index={index + 1} key={index} />
            ))}
        </>
    );
}

function SpendBar({ meter }: { meter: CategoryBudget }) {
    const percent = Math.min(PERCENT, Math.round((meter.spent / Math.max(meter.effectiveLimit, 1)) * PERCENT));
    return (
        <div className="bg-app-fill mt-4 h-1.5 overflow-hidden rounded-full">
            <ChartSpan className="bg-app-tint block h-full rounded-full" value={percent} />
        </div>
    );
}

function ReminderCard({ time }: { time: string }) {
    const { rhythm } = useIntlayer("dashboard-onboarding");
    return (
        <div className="app-rise-in border-app-rule rounded-app-md mt-3 flex items-start gap-2.5 border px-3 py-2.5">
            <LogoMark className="text-app-tint mt-0.5 size-5 shrink-0" />
            <span className="text-app-label min-w-0 flex-1">
                <span className="flex justify-between gap-3 font-medium">
                    Outlayr
                    <span className="dash-figure text-muted-foreground font-normal">{time}</span>
                </span>
                <span className="text-muted-foreground block">{rhythm.today}</span>
            </span>
        </div>
    );
}

function Flash({ children, text }: { children: ReactNode; text: string }) {
    const [first] = useState(text);
    return (
        <span className={cn("rounded-app-sm -mx-1 inline-block px-1", text !== first && "app-tint-flash")} key={text}>
            {children}
        </span>
    );
}

const panelMotion = flowMotionFrom("onboarding-panel");

export function LedgerPanel({
    currency,
    draft,
    draftCurrency = currency,
    reminder,
    step,
}: {
    currency: string;
    draft: LedgerDraft | null;
    draftCurrency?: string;
    reminder: ReminderAnswer;
    step: OnboardingScreen;
}) {
    const { currency: currencyCopy, done: doneCopy, firstEntry, panel } = useIntlayer("dashboard-onboarding");
    const { money, clockTime } = useDisplayFormat();
    const date = useDateFormat();
    const factOf = useCategoryFacts();
    const { currentKey, drafting, entries, ledger, meter, period, rows, spent } = usePanelData(draft);
    const periodTitle = usePeriodTitle(ledger.firstDayOfMonth, currentKey);
    const month = periodTitle(period);
    const shownCurrency = rows.length === 0 ? currency : ledger.currency;
    let reminderText: string = panel.notSet.value;
    if (reminder === null) {
        reminderText = doneCopy.noReminder.value;
    }
    if (reminder !== "unset" && reminder !== null) {
        reminderText = clockTime(clockOf(reminder));
    }
    const figures = money(spent, shownCurrency);
    const count = draft === null ? rows.length : rows.length + 1;
    // Every step mounts this panel again, so only the first one enters and only rows that differ dissolve.
    const motion = useContext(StepMotionContext);
    const newRows = motion !== null && step !== "currency" && !(step === "rhythm" && motion === "next");
    let rowsKey = newRows ? undefined : "rows";
    if (step === "first-entry" || (step === "done" && rows.length < 2)) {
        // The entry just saved is the draft row that was already there.
        rowsKey = "entry";
    }

    let body: ReactNode;
    if (step === "auto-log") {
        body = (
            <>
                <GlyphRow icon={CreditCardIcon} index={0} label={panel.cardTap.value} />
                <GlyphRow icon={Notification03Icon} index={1} label={panel.bankNotification.value} />
            </>
        );
    } else if (drafting && draft !== null) {
        const facts = factOf(draft.categoryId);
        body = (
            <PanelRow
                key={0}
                amount={money(draft.amount === 0 ? 0 : -draft.amount, draftCurrency)}
                date={date.day(ledger.today)}
                name={facts.name === "" ? firstEntry.category.value : facts.name}
                tile={<CategoryTile color={facts.color} emoji={facts.emoji} icon={facts.icon} />}
            />
        );
    } else if (rows.length > 0) {
        body = rows.slice(0, ROWS_SHOWN).map((row, index) => {
            const facts = factOf(row.categoryId);
            return (
                <PanelRow
                    amount={money(row.income ? row.amount : -row.amount, ledger.currency, "always")}
                    date={date.day(row.day)}
                    income={row.income}
                    index={index}
                    // By place, so the draft row becomes the saved one.
                    key={index}
                    name={facts.name === "" ? firstEntry.category.value : facts.name}
                    tile={<CategoryTile color={facts.color} emoji={facts.emoji} icon={facts.icon} />}
                />
            );
        });
    } else {
        body = <EmptyRows />;
    }

    return (
        <div
            className="border-app-rule bg-background rounded-app-2xl w-full border p-6"
            data-entered={motion === null ? undefined : ""}
            ref={panelMotion}
        >
            <div
                className="app-row-in mb-6 flex items-baseline justify-between gap-4"
                data-flow-key="month"
                style={styleOf(0)}
            >
                <span className="text-app-title font-semibold">{month}</span>
                <span className="text-app-label text-muted-foreground">
                    {currencyCopy.inCode({ code: shownCurrency })}
                </span>
            </div>
            <div className="app-row-in" data-flow-key="total" style={styleOf(1)}>
                <p className="dash-figure text-app-figure leading-tight font-semibold tracking-tight wrap-anywhere tabular-nums">
                    <Flash text={figures}>{figures}</Flash>
                </p>
                <p className="text-app-body text-muted-foreground">{panel.spentThisMonth}</p>
            </div>
            {meter === null ? null : <SpendBar meter={meter} />}
            <dl
                className="app-row-in border-app-rule mt-6 grid grid-cols-2 border-y"
                data-flow-key="facts"
                style={styleOf(2)}
            >
                <div className="py-3 pr-4">
                    <dt className="text-app-caption text-muted-foreground">{panel.entries}</dt>
                    <dd className="dash-figure text-app-label mt-0.5 font-medium">
                        <Flash text={String(entries)}>{entries}</Flash>
                    </dd>
                </div>
                <div className="border-app-rule border-l py-3 pl-4">
                    <dt className="text-app-caption text-muted-foreground">{panel.reminder}</dt>
                    <dd className="dash-figure text-app-label mt-0.5 font-medium">
                        <Flash text={reminderText}>{reminderText}</Flash>
                    </dd>
                </div>
            </dl>
            {step === "rhythm" && reminder !== "unset" && reminder !== null ? (
                <ReminderCard time={clockTime(clockOf(reminder))} />
            ) : null}
            <div
                className="app-row-in mt-6 flex items-baseline justify-between gap-3"
                data-flow-key="heading"
                style={styleOf(3)}
            >
                <h2 className="text-app-title font-semibold">{firstEntry.transactions}</h2>
                {step === "done" ? (
                    <span className="dash-figure text-app-label text-muted-foreground">
                        {count === 1
                            ? panel.lines({ count: String(count) })
                            : panel.linesMany({ count: String(count) })}
                    </span>
                ) : null}
            </div>
            <div className="mt-1" data-flow-group data-flow-key={rowsKey}>
                {body}
            </div>
            {step === "done" && reminder !== "unset" && reminder !== null ? (
                <div className={`${ROW} text-app-label text-muted-foreground`}>
                    <LogoMark className="size-4 shrink-0" />
                    <span className="min-w-0">{panel.tonight({ time: clockTime(clockOf(reminder)) })}</span>
                </div>
            ) : null}
        </div>
    );
}

const bandMotion = flowMotionFrom("onboarding-band");

/** The panel's phone shape: the month, the figure and the one row a draft or a saved entry lands. */
export function LedgerBand({
    currency,
    draft,
    draftCurrency = currency,
    step,
}: {
    currency: string;
    draft: LedgerDraft | null;
    draftCurrency?: string;
    step: OnboardingScreen;
}) {
    const { currency: currencyCopy, firstEntry } = useIntlayer("dashboard-onboarding");
    const { money } = useDisplayFormat();
    const date = useDateFormat();
    const factOf = useCategoryFacts();
    const { currentKey, drafting, ledger, period, rows, spent } = usePanelData(draft);
    const motion = useContext(StepMotionContext);
    const periodTitle = usePeriodTitle(ledger.firstDayOfMonth, currentKey);
    const month = periodTitle(period);
    const latest = step === "done" ? rows[0] : undefined;
    const shown =
        drafting && draft !== null
            ? {
                  amount: money(draft.amount === 0 ? 0 : -draft.amount, draftCurrency),
                  categoryId: draft.categoryId,
                  day: ledger.today,
                  income: false,
              }
            : latest && {
                  ...latest,
                  amount: money(latest.income ? latest.amount : -latest.amount, ledger.currency, "always"),
              };
    const facts = factOf(shown?.categoryId ?? null);
    const shownCurrency = rows.length === 0 ? currency : ledger.currency;
    return (
        <div
            className="border-app-rule bg-app-group rounded-app-xl border px-4 py-3"
            data-entered={motion === null ? undefined : ""}
            ref={bandMotion}
        >
            <div className="flex items-baseline justify-between gap-3" data-flow-key="month">
                <span className="text-app-title font-semibold">{month}</span>
                <span className="text-app-label text-muted-foreground">
                    {currencyCopy.inCode({ code: shownCurrency })}
                </span>
            </div>
            <p
                className="dash-figure text-app-figure font-semibold tracking-tight wrap-anywhere tabular-nums"
                data-flow-key="total"
            >
                {money(spent, shownCurrency)}
            </p>
            <div data-flow-key="row">
                {shown === undefined ? null : (
                    <PanelRow
                        amount={shown.amount}
                        date={date.day(shown.day)}
                        income={shown.income}
                        name={facts.name === "" ? firstEntry.category.value : facts.name}
                        tile={<CategoryTile color={facts.color} emoji={facts.emoji} icon={facts.icon} />}
                    />
                )}
            </div>
        </div>
    );
}
