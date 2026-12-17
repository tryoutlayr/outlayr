import { Fragment } from "react";
import type { ReactNode } from "react";
import { useIntlayer } from "react-intlayer";

import { useDashboard } from "@/components/dashboard/shell/dashboard";
import type { Scope } from "@/lib/dashboard-series-ledger";

import { useInsightsFormat } from "../format";
import { Headline, HeadlineFigure } from "../shell/headline";
import type { Daybook } from "./days";
import { useCategoryLabel, useDaybookFormat } from "./format";
import { headlineOf } from "./headline";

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

export function Lead({ book, scope }: { book: Daybook; scope: Scope }) {
    const { ledger } = useDashboard();
    const copy = useIntlayer("dashboard-insights-overview").headline;
    const fmt = useInsightsFormat(ledger);
    const dayFmt = useDaybookFormat();
    const categoryName = useCategoryLabel();
    const fact = headlineOf(ledger, book, scope);
    const entriesNode = (count: number) => {
        const slot = token("entryCount");
        const template = count === 1 ? copy.entryOne({ count: slot }).value : copy.entryMany({ count: slot }).value;
        return marked(template, { [slot]: figure(String(count)) });
    };
    const merchantsNode = (count: number) => {
        const slot = token("merchantCount");
        const template =
            count === 1 ? copy.merchantOne({ count: slot }).value : copy.merchantMany({ count: slot }).value;
        return marked(template, { [slot]: figure(String(count)) });
    };

    let title: ReactNode;
    let support: ReactNode = null;
    switch (fact.kind) {
        case "singleAccount": {
            const account = ledger.accounts.get(fact.accountId)?.name ?? "";
            const category = categoryName(fact.categoryId);
            const amount = token("amount");
            title = marked(copy.singleAccount({ account, amount, category }).value, {
                [amount]: figure(fmt.whole(fact.amount)),
            });
            const entries = token("entries");
            const merchants = token("merchants");
            support = marked(
                copy.singleAccountSupport({
                    entries,
                    merchants,
                    period: fmt.spanShort(book.period),
                }).value,
                {
                    [entries]: entriesNode(fact.entryCount),
                    [merchants]: merchantsNode(fact.merchantCount),
                }
            );
            break;
        }
        case "dominant": {
            const category = categoryName(fact.categoryId);
            const percent = token("percent");
            title = marked(copy.dominant({ category, percent }).value, {
                [percent]: figure(fmt.share(fact.percent)),
            });
            const amount = token("amount");
            const total = token("total");
            if (fact.date === null) {
                support = marked(copy.dominantSupportNoDate({ amount, category, total }).value, {
                    [amount]: figure(fmt.whole(fact.amount)),
                    [total]: figure(fmt.whole(fact.total)),
                });
            } else {
                const date = token("date");
                support = marked(copy.dominantSupport({ amount, category, date, total }).value, {
                    [amount]: figure(fmt.whole(fact.amount)),
                    [date]: figure(fmt.date(fact.date)),
                    [total]: figure(fmt.whole(fact.total)),
                });
            }
            break;
        }
        case "busyDay": {
            const weekday = dayFmt.weekdayLong(fact.day);
            const count = token("count");
            title = marked(copy.busyDay({ count, weekday }).value, {
                [count]: figure(String(fact.count)),
            });
            const amount = token("amount");
            const date = token("date");
            const total = token("total");
            support = marked(
                copy.busyDaySupport({
                    amount,
                    category: categoryName(fact.categoryId),
                    date,
                    total,
                }).value,
                {
                    [amount]: figure(fmt.whole(fact.amount)),
                    [date]: figure(fmt.date(fact.day)),
                    [total]: figure(fmt.whole(fact.total)),
                }
            );
            break;
        }
        case "twoDays": {
            const percent = token("percent");
            title = marked(copy.twoDays({ percent }).value, {
                [percent]: figure(fmt.share(fact.percent)),
            });
            const amount = token("amount");
            const dateA = token("dateA");
            const dateB = token("dateB");
            const total = token("total");
            support = marked(
                copy.twoDaysSupport({
                    amount,
                    categoryA: categoryName(fact.categoryA),
                    categoryB: categoryName(fact.categoryB),
                    dateA,
                    dateB,
                    total,
                }).value,
                {
                    [amount]: figure(fmt.whole(fact.amount)),
                    [dateA]: figure(fmt.date(fact.dateA)),
                    [dateB]: figure(fmt.date(fact.dateB)),
                    [total]: figure(fmt.whole(fact.total)),
                }
            );
            break;
        }
        case "weekDay": {
            const weekday = dayFmt.weekdayLong(fact.day);
            const percent = token("percent");
            title = marked(copy.weekDay({ percent, weekday }).value, {
                [percent]: figure(fmt.share(fact.percent)),
            });
            const amount = token("amount");
            const total = token("total");
            support = marked(
                copy.weekDaySupport({
                    amount,
                    category: categoryName(fact.categoryId),
                    total,
                }).value,
                {
                    [amount]: figure(fmt.whole(fact.amount)),
                    [total]: figure(fmt.whole(fact.total)),
                }
            );
            break;
        }
        case "year": {
            const amount = token("amount");
            const template =
                ledger.today.slice(0, 4) === fact.year
                    ? copy.yearSpent({ amount, year: fact.year })
                    : copy.yearSpentPast({ amount, year: fact.year });
            title = marked(template.value, { [amount]: figure(fmt.whole(fact.total)) });
            const lowestAmount = token("lowestAmount");
            const lowest = marked(
                copy.yearLowest({
                    amount: lowestAmount,
                    month: dayFmt.monthLong(fact.lowestKey),
                }).value,
                { [lowestAmount]: figure(fmt.whole(fact.lowestAmount)) }
            );
            const led =
                fact.leaderId === null ? null : ` ${copy.yearLed({ category: categoryName(fact.leaderId) }).value}`;
            support = (
                <>
                    {lowest}
                    {led}
                </>
            );
            break;
        }
        default: {
            const amount = token("amount");
            title = marked(copy.fallback({ amount }).value, {
                [amount]: figure(fmt.whole(fact.amount)),
            });
            const entries = token("entries");
            support = marked(
                copy.fallbackSupport({
                    entries,
                    period: fmt.spanShort(book.period),
                }).value,
                { [entries]: entriesNode(fact.entryCount) }
            );
        }
    }

    return (
        <div data-daybook="lead" key={JSON.stringify(fact)}>
            <Headline support={support} title={title} />
        </div>
    );
}
