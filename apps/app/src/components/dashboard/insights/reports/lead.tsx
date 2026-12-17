import { Fragment } from "react";
import type { ReactNode } from "react";

import { Headline, HeadlineFigure } from "../shell/headline";
import type { Arrangement } from "./card";
import type { Report } from "./model";
import type { ReportWords } from "./words";

const MARK = "\uE000";
const token = (slot: string) => `${MARK}${slot}${MARK}`;

const figure = (value: ReactNode) => <HeadlineFigure>{value}</HeadlineFigure>;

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

export interface ReportHeadlineProps {
    arrangement: Arrangement;
    report: Report;
    support: ReactNode;
    words: ReportWords;
}

/** The saved report's sentence, built from its own total and measure. */
export function ReportHeadline({ arrangement, report, support, words }: ReportHeadlineProps) {
    const { copy, measureValue } = words;
    const { measure, totals } = report;
    const value = measureValue(measure, totals.total);
    const amount = token("amount");
    const count = token("count");
    let title: ReactNode;
    switch (arrangement.measure) {
        case "income": {
            title = marked(copy.headline.earned({ amount }).value, { [amount]: figure(value) });
            break;
        }
        case "net": {
            title = marked(copy.headline.net({ amount }).value, { [amount]: figure(value) });
            break;
        }
        case "count": {
            const template =
                totals.total === 1 ? copy.headline.countOne({ count }).value : copy.headline.countMany({ count }).value;
            title = marked(template, { [count]: figure(value) });
            break;
        }
        case "average": {
            title = marked(copy.headline.average({ amount }).value, { [amount]: figure(value) });
            break;
        }
        default: {
            title = marked(copy.headline.spent({ amount }).value, { [amount]: figure(value) });
        }
    }
    return (
        <div data-report="lead">
            <Headline support={support} title={title} />
        </div>
    );
}
