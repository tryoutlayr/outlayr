import { Fragment } from "react";
import type { ReactNode } from "react";
import { useIntlayer, useLocale } from "react-intlayer";

import { titled } from "@/components/dashboard/home/format";
import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { cn } from "@/lib/utils";

import { useInsightsFormat } from "../format";
import { Headline, HeadlineFigure } from "../shell/headline";
import type { HeadlineFact } from "./model";
import type { Measure } from "./options";

const MARK = "\uE000";
const token = (slot: string) => `${MARK}${slot}${MARK}`;

function figureOf(value: string) {
    return <HeadlineFigure>{value}</HeadlineFigure>;
}

function marked(template: string, figures: Record<string, string>): ReactNode {
    const keys = Object.keys(figures);
    if (keys.length === 0) {
        return template;
    }
    const pattern = new RegExp(`(${keys.join("|")})`, "u");
    return template
        .split(pattern)
        .filter((part) => part !== "")
        .map((part, index) => {
            const value = figures[part];
            return value === undefined ? part : <Fragment key={index}>{figureOf(value)}</Fragment>;
        });
}

const partialTitle = (
    words: ReturnType<typeof useIntlayer<"dashboard-insights-year">>["headline"],
    measure: Measure,
    months: number,
    amount: string
) => {
    if (measure === "kept") {
        return months === 1
            ? words.partialKeptOne({ amount }).value
            : words.partialKeptMany({ amount, count: String(months) }).value;
    }
    if (measure === "spent") {
        return months === 1
            ? words.partialSpentOne({ amount }).value
            : words.partialSpentMany({ amount, count: String(months) }).value;
    }
    return months === 1
        ? words.partialIncomeOne({ amount }).value
        : words.partialIncomeMany({ amount, count: String(months) }).value;
};

/** The Year headline: a best or short-year finding with its supporting figures, or the empty-year fallback. */
export function YearLead({
    className,
    fact,
    phone = false,
}: {
    className?: string;
    fact: HeadlineFact;
    phone?: boolean;
}) {
    const { ledger } = useDashboard();
    const { locale } = useLocale();
    const copy = useIntlayer("dashboard-insights-year");
    const words = copy.headline;
    const fmt = useInsightsFormat(ledger);
    const monthName = (key: string) => fmt.longMonth(`${key}-15`);
    const monthStart = (key: string) => titled(monthName(key), locale);

    let title: ReactNode;
    let support: ReactNode = null;

    if (fact.kind === "empty") {
        title = words.emptyTitle({ year: fact.year }).value;
        support = words.emptyBody.value;
    } else if (fact.kind === "partial") {
        const amount = token("amount");
        title = marked(partialTitle(words, fact.measure, fact.months, amount), {
            [amount]: fmt.whole(fact.total),
        });
        const last = monthName(fact.lastMonth);
        let second: ReactNode;
        if (fact.measure === "kept") {
            if (fact.rate === null) {
                const average = token("average");
                second = marked(words.keptAverage({ average, month: last }).value, {
                    [average]: fmt.whole(fact.average),
                });
            } else {
                const percent = token("percent");
                second = marked(words.keptRate({ month: last, percent }).value, {
                    [percent]: fmt.share(fact.rate),
                });
            }
        } else if (fact.measure === "spent") {
            const average = token("average");
            second = marked(words.spentAverage({ average, month: last }).value, {
                [average]: fmt.whole(fact.average),
            });
        } else {
            const average = token("average");
            second = marked(words.incomeAverage({ average, month: last }).value, {
                [average]: fmt.whole(fact.average),
            });
        }
        const first = fact.firstEntry === null ? null : words.firstEntries({ month: monthName(fact.firstEntry) }).value;
        support =
            first === null ? (
                second
            ) : (
                <>
                    {first} {second}
                </>
            );
    } else {
        const best = monthStart(fact.month);
        const titleText = (() => {
            if (fact.measure === "kept") {
                return words.keptBest({ month: best }).value;
            }
            if (fact.measure === "spent") {
                return words.spentBest({ month: best }).value;
            }
            return words.incomeBest({ month: best }).value;
        })();
        title = titleText;
        if (fact.selected !== null) {
            const bestValue = token("best");
            const selectedValue = token("value");
            const month = monthName(fact.selected.key);
            const template = (() => {
                if (fact.measure === "kept") {
                    return words.keptCompare({
                        best: bestValue,
                        bestMonth: best,
                        month,
                        value: selectedValue,
                    }).value;
                }
                if (fact.measure === "spent") {
                    return words.spentCompare({
                        best: bestValue,
                        bestMonth: best,
                        month,
                        value: selectedValue,
                    }).value;
                }
                return words.incomeCompare({
                    best: bestValue,
                    bestMonth: best,
                    month,
                    value: selectedValue,
                }).value;
            })();
            support = marked(template, {
                [bestValue]: fmt.whole(fact.value),
                [selectedValue]: fmt.whole(fact.selected.value),
            });
        } else if (phone) {
            const average = token("average");
            const amount = token("amount");
            const template = (() => {
                if (fact.measure === "kept") {
                    return words.keptBestPhone({ average, kept: amount, month: best }).value;
                }
                if (fact.measure === "spent") {
                    return words.spentBestPhone({ average, month: best, spent: amount }).value;
                }
                return words.incomeBestPhone({ average, income: amount, month: best }).value;
            })();
            support = marked(template, {
                [amount]: fmt.whole(fact.value),
                [average]: fmt.whole(fact.average),
            });
        } else if (fact.measure === "kept") {
            const spent = token("spent");
            const kept = token("kept");
            support = marked(words.keptBestSupport({ kept, month: best, spent }).value, {
                [kept]: fmt.whole(fact.kept),
                [spent]: fmt.whole(fact.spent),
            });
        } else {
            const total = token("total");
            const amount = fact.measure === "spent" ? token("spent") : token("income");
            const last = monthName(fact.lastMonth);
            const template =
                fact.measure === "spent"
                    ? words.spentBestSupport({ lastMonth: last, month: best, spent: amount, total }).value
                    : words.incomeBestSupport({ income: amount, lastMonth: last, month: best, total }).value;
            support = marked(template, {
                [amount]: fmt.whole(fact.value),
                [total]: fmt.whole(fact.total),
            });
        }
    }

    return (
        <div className={cn("min-w-0", className)} data-year="lead">
            <Headline support={support} title={title} />
        </div>
    );
}
