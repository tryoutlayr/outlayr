import { Fragment } from "react";
import type { ReactNode } from "react";
import { useIntlayer } from "react-intlayer";

import { useDashboard } from "@/components/dashboard/shell/dashboard";
import type { Period } from "@/lib/dashboard-series-period";
import { cn } from "@/lib/utils";

import { useInsightsFormat } from "../format";
import type { Daybook } from "../overview/days";
import { useCategoryLabel } from "../overview/format";
import { Headline, HeadlineFigure } from "../shell/headline";
import { recapHeadlineOf } from "./headline";
import type { Recap } from "./model";
import { topDaysOf } from "./summary";

const MARK = "\uE000";
const token = (slot: string) => `${MARK}${slot}${MARK}`;

const figure = (value: string) => <HeadlineFigure>{value}</HeadlineFigure>;

function marked(template: string, nodes: Record<string, ReactNode>): ReactNode {
    const keys = Object.keys(nodes);
    if (keys.length === 0) {
        return template;
    }
    const pattern = new RegExp(`(${keys.join("|")})`, "u");
    return template
        .split(pattern)
        .filter((part) => part !== "")
        .map((part, index) => {
            const node = nodes[part];
            return node === undefined ? part : <Fragment key={index}>{node}</Fragment>;
        });
}

function topDaysSupport(
    book: Daybook,
    categoryLabel: (id: string | null) => string,
    copy: ReturnType<typeof useIntlayer<"dashboard-insights-recap">>["headline"],
    formatPercent: (ratio: number) => string
): ReactNode {
    const days = topDaysOf(book);
    const total = book.kind === "year" ? 0 : book.spent;
    if (days.length === 0 || total <= 0) {
        return null;
    }
    const share = days.reduce((sum, day) => sum + day.spent, 0) / total;
    const percent = token("percent");
    const [firstDay, secondDay] = days;
    const firstName = categoryLabel(firstDay?.topCategoryId ?? null);
    const secondName = secondDay === undefined ? "" : categoryLabel(secondDay.topCategoryId ?? null);
    if (secondDay !== undefined && secondName !== "" && secondName !== firstName) {
        return marked(copy.topDaysTwo({ first: firstName, percent, second: secondName }).value, {
            [percent]: figure(formatPercent(share)),
        });
    }
    if (firstName === "") {
        return null;
    }
    return marked(copy.topDaysSame({ first: firstName, percent }).value, {
        [percent]: figure(formatPercent(share)),
    });
}

/** The computed section sentence and its supporting line. */
export function RecapLead({
    book,
    className,
    incomeTracking,
    period,
    priorName,
    recap,
}: {
    book: Daybook;
    className?: string;
    incomeTracking: boolean;
    period: Period;
    priorName: string;
    recap: Recap;
}) {
    const { ledger } = useDashboard();
    const copy = useIntlayer("dashboard-insights-recap").headline;
    const fmt = useInsightsFormat(ledger);
    const categoryLabel = useCategoryLabel();
    const fact = recapHeadlineOf({ income: book.income, incomeTracking, kept: book.kept });
    const monthName = fmt.spanShort(period);
    const delta = recap.spent - recap.priorSpent;

    let title: ReactNode;
    let support: ReactNode = null;

    if (fact.kind === "kept") {
        const percent = token("percent");
        title = marked(copy.keptTitle({ percent }).value, { [percent]: figure(fmt.share(fact.percent)) });
        const amount = token("amount");
        const change = token("delta");
        const nodes = {
            [amount]: figure(fmt.whole(recap.spent)),
            [change]: figure(fmt.whole(Math.abs(delta))),
        };
        let template: string;
        if (recap.priorSpent <= 0) {
            template = copy.spentTitle({ amount, month: monthName }).value;
        } else if (delta > 0) {
            template = copy.spentCompareMore({ amount, delta: change, month: monthName, prior: priorName }).value;
        } else if (delta < 0) {
            template = copy.spentCompareLess({ amount, delta: change, month: monthName, prior: priorName }).value;
        } else {
            template = copy.spentCompareSame({ amount, month: monthName, prior: priorName }).value;
        }
        support = marked(template, nodes);
    } else {
        const amount = token("amount");
        title = marked(copy.spentTitle({ amount, month: monthName }).value, {
            [amount]: figure(fmt.whole(recap.spent)),
        });
        let change: ReactNode = null;
        if (recap.priorSpent > 0) {
            if (delta > 0) {
                const changeToken = token("delta");
                change = marked(copy.changeMore({ delta: changeToken, prior: priorName }).value, {
                    [changeToken]: figure(fmt.whole(delta)),
                });
            } else if (delta < 0) {
                const changeToken = token("delta");
                change = marked(copy.changeLess({ delta: changeToken, prior: priorName }).value, {
                    [changeToken]: figure(fmt.whole(Math.abs(delta))),
                });
            } else {
                change = marked(copy.changeSame({ prior: priorName }).value, {});
            }
        }
        const days = topDaysSupport(book, categoryLabel, copy, fmt.share);
        support =
            change !== null && days !== null ? (
                <>
                    {change} {days}
                </>
            ) : (
                (change ?? days)
            );
    }

    return (
        <div
            className={cn("min-w-0", className)}
            data-recap="lead"
            key={JSON.stringify([fact, recap.spent, recap.priorSpent, book.income, book.kept])}
        >
            <Headline className="pt-4 pb-6 max-md:pt-3 max-md:pb-4" support={support} title={title} />
        </div>
    );
}
