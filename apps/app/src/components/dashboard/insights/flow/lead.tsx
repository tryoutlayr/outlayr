import { Fragment } from "react";
import type { ReactNode } from "react";
import { useIntlayer } from "react-intlayer";

import { useCategoryName } from "@/components/dashboard/home/format";
import { useDashboard } from "@/components/dashboard/shell/dashboard";
import type { Period } from "@/lib/dashboard-series-period";

import { useInsightsFormat } from "../format";
import { Headline, HeadlineFigure } from "../shell/headline";
import type { FlowHeadline } from "./model";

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

/** The computed section sentence and its supporting line. */
export function FlowLead({ fact, span }: { fact: FlowHeadline; span: Period }) {
    const { ledger } = useDashboard();
    const copy = useIntlayer("dashboard-insights-flow").headline;
    const fmt = useInsightsFormat(ledger);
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
        case "incomeOff": {
            const amount = token("amount");
            title = marked(copy.spentPeriod({ amount, period: fmt.spanName(span) }).value, {
                [amount]: figure(fmt.whole(fact.amount)),
            });
            if (fact.weekShare !== null && fact.weekShare >= 0.4) {
                const percent = token("percent");
                support = (
                    <>
                        {copy.incomeOff}{" "}
                        {marked(copy.firstWeek({ percent }).value, { [percent]: figure(fmt.share(fact.weekShare)) })}
                    </>
                );
            } else {
                support = copy.incomeOff;
            }
            break;
        }
        case "noIncome":
        case "spent": {
            const amount = token("amount");
            title = marked(copy.spentPeriod({ amount, period: fmt.spanName(span) }).value, {
                [amount]: figure(fmt.whole(fact.amount)),
            });
            support = fact.kind === "noIncome" ? copy.noIncome : null;
            break;
        }
        case "deficit": {
            const amount = token("amount");
            title = marked(copy.deficit({ amount }).value, { [amount]: figure(fmt.whole(fact.amount)) });
            const income = token("income");
            const spent = token("spent");
            support = marked(copy.deficitSupport({ income, spent }).value, {
                [income]: figure(fmt.whole(fact.income)),
                [spent]: figure(fmt.whole(fact.spent)),
            });
            break;
        }
        case "beyond": {
            const amount = token("amount");
            let template = copy.beyondLaterDeposit({ amount });
            if (fact.salary && fact.first) {
                template = copy.beyondFirstPaycheck({ amount });
            } else if (fact.salary) {
                template = copy.beyondLaterPaycheck({ amount });
            } else if (fact.first) {
                template = copy.beyondFirstDeposit({ amount });
            }
            title = marked(template.value, { [amount]: figure(fmt.whole(fact.amount)) });
            const spent = token("spent");
            const kept = token("kept");
            if (fact.depositCount === 1) {
                const templateSupport = fact.salary
                    ? copy.dipPaycheckOne({ kept, spent })
                    : copy.dipDepositOne({ kept, spent });
                support = marked(templateSupport.value, {
                    [kept]: figure(fmt.whole(fact.kept)),
                    [spent]: figure(fmt.whole(fact.spent)),
                });
            } else {
                const count = token("count");
                const templateSupport = fact.salary
                    ? copy.dipPaycheckMany({ count, kept, spent })
                    : copy.dipDepositMany({ count, kept, spent });
                support = marked(templateSupport.value, {
                    [count]: figure(String(fact.depositCount)),
                    [kept]: figure(fmt.whole(fact.kept)),
                    [spent]: figure(fmt.whole(fact.spent)),
                });
            }
            break;
        }
        case "deposits": {
            const count = token("count");
            const days = token("days");
            title = marked(copy.deposits({ count, days }).value, {
                [count]: figure(String(fact.count)),
                [days]: figure(String(fact.days)),
            });
            const kept = token("kept");
            const income = token("income");
            support = marked(copy.depositsSupport({ income, kept }).value, {
                [income]: figure(fmt.whole(fact.income)),
                [kept]: figure(fmt.whole(fact.kept)),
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
                [income]: figure(fmt.whole(fact.income)),
                [kept]: figure(fmt.whole(fact.kept)),
                [spent]: figure(fmt.whole(fact.spent)),
            });
            break;
        }
        case "kept": {
            const kept = token("kept");
            const income = token("income");
            title = marked(copy.kept({ income, kept }).value, {
                [income]: figure(fmt.whole(fact.income)),
                [kept]: figure(fmt.whole(fact.kept)),
            });
            if (fact.share !== null) {
                const percent = token("percent");
                support = marked(copy.keptSupport({ percent }).value, {
                    [percent]: figure(fmt.share(fact.share)),
                });
            }
            break;
        }
        case "category": {
            const category = categoryOf(fact.categoryId);
            const amount = token("amount");
            title = marked(copy.category({ amount, category }).value, {
                [amount]: figure(fmt.whole(fact.amount)),
            });
            const share = token("share");
            if (fact.delta === null) {
                support = marked(copy.categorySupport({ share }).value, {
                    [share]: figure(fmt.share(fact.share)),
                });
            } else {
                const delta = token("delta");
                const template =
                    fact.delta > 0
                        ? copy.categorySupportMore({ delta, share })
                        : copy.categorySupportLess({ delta, share });
                support = marked(template.value, {
                    [delta]: figure(fmt.whole(Math.abs(fact.delta))),
                    [share]: figure(fmt.share(fact.share)),
                });
            }
            break;
        }
        default: {
            return null;
        }
    }
    return (
        <div data-flow-headline key={JSON.stringify(fact)}>
            <Headline support={support} title={title} />
        </div>
    );
}
