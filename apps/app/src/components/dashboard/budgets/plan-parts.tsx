import ArrowLeft01Icon from "@hugeicons/core-free-icons/ArrowLeft01Icon";
import ArrowRight01Icon from "@hugeicons/core-free-icons/ArrowRight01Icon";
import ChevronDownIcon from "@hugeicons/core-free-icons/ChevronDownIcon";
import type { MonthKey } from "@outlayr/money/year-plan";
import { useState } from "react";
import type { ReactNode } from "react";
import { useIntlayer } from "react-intlayer";

import { Glyph } from "@/components/dashboard/accounts/glyph";
import { useCategoryName } from "@/components/dashboard/home/format";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useNumberLocale } from "@/lib/exchange-locale";
import { cn } from "@/lib/utils";

import { useMonthNames } from "./bud";
import { periodKeyOfMonth, UNCATEGORIZED_IN, UNCATEGORIZED_OUT } from "./plan-model";
import type { PlanCategoryMeta } from "./plan-model";

export const INCOME_COLOR = "var(--color-app-income)";
export const SPENDING_COLOR = "var(--color-app-trace)";
export const SAVED_COLOR = "var(--color-app-kept)";
export const LEFT_COLOR = "var(--color-app-worth)";

const pad = (value: number) => String(value).padStart(2, "0");

export function usePlanName() {
    const copy = useIntlayer("dashboard-budgets-plan");
    const categoryName = useCategoryName();
    return (meta: Pick<PlanCategoryMeta, "id" | "name"> | undefined) => {
        if (!meta || meta.id === UNCATEGORIZED_OUT) {
            return copy.uncategorizedOut.value;
        }
        if (meta.id === UNCATEGORIZED_IN) {
            return copy.uncategorizedIn.value;
        }
        return categoryName({ id: meta.id, name: meta.name ?? "" });
    };
}

export function usePlanMonths() {
    const names = useMonthNames();
    return {
        long: (key: MonthKey) => names.long(periodKeyOfMonth(key)),
        month: (key: MonthKey) => names.month(periodKeyOfMonth(key)),
        short: (key: MonthKey) => names.short(periodKeyOfMonth(key)),
    };
}

/** Whole units for the annual table, without a currency symbol; the header names the currency once. */
export function usePlainNumbers() {
    const numberLocale = useNumberLocale();
    const format = new Intl.NumberFormat(numberLocale, { maximumFractionDigits: 0 });
    return (amount: number) => format.format(amount === 0 ? 0 : amount);
}

/** One decimal of a ratio, such as "106.3%" for the share of income spent. */
export function usePercentOne() {
    const numberLocale = useNumberLocale();
    const format = new Intl.NumberFormat(numberLocale, {
        maximumFractionDigits: 1,
        minimumFractionDigits: 1,
        style: "percent",
    });
    return (ratio: number) => format.format(ratio);
}

export function PlanCardHead({ aside, title }: { aside?: ReactNode; title: ReactNode }) {
    return (
        <div className="border-app-rule flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 border-b py-2">
            <h2 className="text-app-title min-w-0 font-[550] tracking-[-0.025em] [overflow-wrap:anywhere]">{title}</h2>
            {aside ? <span className="dash-figure text-muted-foreground text-app-label">{aside}</span> : null}
        </div>
    );
}

interface PeriodStepperProps {
    canNext: boolean;
    canPrev: boolean;
    children?: ReactNode;
    label: string;
    next: string;
    onStep: (steps: number) => void;
    previous: string;
}

function PeriodStepper({ canNext, canPrev, children, label, next, onStep, previous }: PeriodStepperProps) {
    const arrow = "text-muted-foreground hover:text-app-ink size-7";
    return (
        <span className="inline-flex items-center gap-0.5 whitespace-nowrap">
            <Button
                aria-label={previous}
                className={arrow}
                disabled={!canPrev}
                onClick={() => onStep(-1)}
                size="icon-sm"
                type="button"
                variant="ghost"
            >
                <Glyph icon={ArrowLeft01Icon} size={16} />
            </Button>
            {children ?? (
                <span className="dash-figure text-app-body px-2 font-medium" aria-live="polite">
                    {label}
                </span>
            )}
            <Button
                aria-label={next}
                className={arrow}
                disabled={!canNext}
                onClick={() => onStep(1)}
                size="icon-sm"
                type="button"
                variant="ghost"
            >
                <Glyph icon={ArrowRight01Icon} size={16} />
            </Button>
        </span>
    );
}

function StepperTrigger({ label }: { label: string }) {
    return (
        <Button className="text-app-body h-8 gap-1 px-1.5 font-medium" size="sm" type="button" variant="ghost">
            <span className="dash-figure">{label}</span>
            <Glyph icon={ChevronDownIcon} className="text-muted-foreground" size={14} />
        </Button>
    );
}

export function PlanYearStepper({
    canNext,
    canPrev,
    first,
    last,
    onPick,
    onStep,
    year,
}: {
    canNext: boolean;
    canPrev: boolean;
    first: number;
    last: number;
    onPick: (year: number) => void;
    onStep: (steps: number) => void;
    year: number;
}) {
    const copy = useIntlayer("dashboard-budgets-plan");
    const [open, setOpen] = useState(false);
    const years = Array.from({ length: last - first + 1 }, (_, index) => first + index);
    return (
        <Popover onOpenChange={setOpen} open={open}>
            <PeriodStepper
                canNext={canNext}
                canPrev={canPrev}
                label={String(year)}
                next={copy.nextYear.value}
                onStep={onStep}
                previous={copy.previousYear.value}
            >
                <PopoverTrigger render={<StepperTrigger label={String(year)} />} />
            </PeriodStepper>
            <PopoverContent align="end" className="w-56 p-2" sideOffset={4}>
                <div className="grid grid-cols-3 gap-0.5">
                    {years.map((choice) => {
                        const selected = choice === year;
                        return (
                            <Button
                                aria-pressed={selected}
                                className={cn("justify-center", selected && "bg-app-highlight text-app-ink")}
                                key={choice}
                                onClick={() => {
                                    onPick(choice);
                                    setOpen(false);
                                }}
                                size="sm"
                                type="button"
                                variant="ghost"
                            >
                                {choice}
                            </Button>
                        );
                    })}
                </div>
            </PopoverContent>
        </Popover>
    );
}

export function PlanMonthStepper({
    canNext,
    canPrev,
    first,
    last,
    onPick,
    onStep,
    periodKey,
}: {
    canNext: boolean;
    canPrev: boolean;
    first: string;
    last: string;
    onPick: (periodKey: string) => void;
    onStep: (steps: number) => void;
    periodKey: string;
}) {
    const copy = useIntlayer("dashboard-budgets");
    const names = useMonthNames();
    const [open, setOpen] = useState(false);
    const [year, setYear] = useState(() => Number(periodKey.slice(0, 4)));
    const firstYear = Number(first.slice(0, 4));
    const lastYear = Number(last.slice(0, 4));
    const months = Array.from({ length: 12 }, (_, index) => `${year}-${pad(index + 1)}`);
    const label = `${names.short(periodKey)} ${year}`;
    return (
        <Popover
            onOpenChange={(next) => {
                setOpen(next);
                if (next) {
                    setYear(Number(periodKey.slice(0, 4)));
                }
            }}
            open={open}
        >
            <PeriodStepper
                canNext={canNext}
                canPrev={canPrev}
                label={label}
                next={copy.next.value}
                onStep={onStep}
                previous={copy.previous.value}
            >
                <PopoverTrigger render={<StepperTrigger label={label} />} />
            </PeriodStepper>
            <PopoverContent align="start" className="w-64 p-2" sideOffset={4}>
                <div className="flex items-center justify-between gap-2">
                    <Button
                        aria-label={copy.month.previousYear.value}
                        disabled={year <= firstYear}
                        onClick={() => setYear((each) => Math.max(firstYear, each - 1))}
                        size="icon-sm"
                        type="button"
                        variant="ghost"
                    >
                        <Glyph icon={ArrowLeft01Icon} size={15} />
                    </Button>
                    <span className="dash-figure text-app-label font-medium">{year}</span>
                    <Button
                        aria-label={copy.month.nextYear.value}
                        disabled={year >= lastYear}
                        onClick={() => setYear((each) => Math.min(lastYear, each + 1))}
                        size="icon-sm"
                        type="button"
                        variant="ghost"
                    >
                        <Glyph icon={ArrowRight01Icon} size={15} />
                    </Button>
                </div>
                <div className="mt-1 grid grid-cols-3 gap-0.5">
                    {months.map((key) => {
                        const disabled = key < first || key > last;
                        const selected = key === periodKey;
                        return (
                            <Button
                                aria-pressed={selected}
                                className={cn("justify-start", selected && "bg-app-highlight text-app-ink")}
                                disabled={disabled}
                                key={key}
                                onClick={() => {
                                    onPick(key);
                                    setOpen(false);
                                }}
                                size="sm"
                                type="button"
                                variant="ghost"
                            >
                                {names.short(key)}
                            </Button>
                        );
                    })}
                </div>
            </PopoverContent>
        </Popover>
    );
}
