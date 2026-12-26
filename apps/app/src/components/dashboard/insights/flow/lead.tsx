import type { ReactNode } from "react";
import { useIntlayer } from "react-intlayer";

import { useCategoryName } from "@/components/dashboard/home/format";
import { useDashboard } from "@/components/dashboard/shell/dashboard";
import type { Period } from "@/lib/dashboard-series-period";

import { figure, Headline, HeadlineFigure, marked, token } from "../shell/headline";
import { useFlowFormat } from "./format";
import type { FlowHeadline } from "./model";

/** The computed section sentence and its supporting line. */
export function FlowLead({ fact, span }: { fact: FlowHeadline; span: Period }) {
    const { ledger } = useDashboard();
    const { headline: copy, between, deposits } = useIntlayer("dashboard-insights-flow");
    const fmt = useFlowFormat(ledger);
    const categoryName = useCategoryName();
    const categoryOf = (categoryId: string) => {
        const category = ledger.categories.get(categoryId);
        return category ? categoryName(category) : categoryId;
    };
    if (fact.kind === "empty") {
        return null;
    }
    let title: ReactNode;
    let support: ReactNode = null;
    switch (fact.kind) {
        case "sinceDeposit": {
            const { day, fromDayStart, income, net, spent, to } = fact.summary;
            const amount = token("amount");
            const template = fromDayStart ? copy.sinceDayStart : copy.sinceDeposit;
            title = marked((spent < 0 ? copy.refunds({ amount }) : template({ amount })).value, {
                [amount]: (
                    <HeadlineFigure className={spent < 0 ? "text-app-income" : "text-app-spend"}>
                        {fmt.amount(Math.abs(spent))}
                    </HeadlineFigure>
                ),
            });
            const end = to === ledger.today ? deposits.today.value : fmt.date(to);
            support = (
                <>
                    {day === to ? end : `${fmt.date(day)} – ${end}`} · {deposits.marker} {figure(fmt.amount(income))} ·{" "}
                    {between.net} {figure(fmt.signed(net))}
                </>
            );
            break;
        }
        case "incomeOff":
        case "noIncome": {
            const amount = token("amount");
            const template =
                fact.amount < 0 ? copy.refunds({ amount }) : copy.spentPeriod({ amount, period: fmt.spanShort(span) });
            title = marked(template.value, {
                [amount]: (
                    <HeadlineFigure className={fact.amount < 0 ? "text-app-income" : "text-app-spend"}>
                        {fmt.amount(Math.abs(fact.amount))}
                    </HeadlineFigure>
                ),
            });
            if (fact.kind === "incomeOff") {
                support = copy.incomeOff;
                if (fact.weekShare !== null && fact.weekShare >= 0.4) {
                    const percent = token("percent");
                    support = (
                        <>
                            {copy.incomeOff}{" "}
                            {marked(copy.firstWeek({ percent }).value, {
                                [percent]: figure(fmt.share(fact.weekShare)),
                            })}
                        </>
                    );
                }
            }
            break;
        }
        case "deficit": {
            const amount = token("amount");
            title = marked(copy.deficit({ amount }).value, { [amount]: figure(fmt.amount(fact.amount)) });
            const income = token("income");
            const spent = token("spent");
            support = marked(copy.deficitSupport({ income, spent }).value, {
                [income]: figure(fmt.amount(fact.income)),
                [spent]: figure(fmt.amount(fact.spent)),
            });
            break;
        }
        case "afterCategory": {
            const category = categoryOf(fact.categoryId);
            const percent = token("percent");
            title = marked(copy.afterCategory({ category, percent }).value, {
                [percent]: figure(fmt.share(fact.percent)),
            });
            const income = token("income");
            const spent = token("spent");
            const kept = token("kept");
            support = marked(copy.afterCategorySupport({ income, kept, spent }).value, {
                [income]: figure(fmt.amount(fact.income)),
                [kept]: figure(fmt.amount(fact.kept)),
                [spent]: figure(fmt.amount(fact.spent)),
            });
            break;
        }
        case "kept": {
            const kept = token("kept");
            const income = token("income");
            title = marked(copy.kept({ income, kept }).value, {
                [income]: figure(fmt.amount(fact.income)),
                [kept]: figure(fmt.amount(fact.kept)),
            });
            if (fact.share !== null) {
                const percent = token("percent");
                support = marked(copy.keptSupport({ percent }).value, {
                    [percent]: figure(fmt.share(fact.share)),
                });
            }
            break;
        }
        default: {
            return null;
        }
    }
    return (
        <div data-flow-headline key={`${span.key}-${fact.kind}`}>
            <Headline
                className="max-md:[&_h1]:text-app-heading max-md:[&_p]:text-app-label [overflow-wrap:anywhere]"
                support={support}
                title={title}
            />
        </div>
    );
}
