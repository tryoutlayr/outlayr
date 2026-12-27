import { useState } from "react";

import { NEARLY_GONE, dissolve, opacityOf } from "@/lib/dissolve";
import { useDisplayFormat } from "@/lib/ledger-settings";
import { cn } from "@/lib/utils";

interface Look {
    align?: "end" | "start";
}

const EDGE = { end: "end-0", start: "start-0" };

function enter(node: HTMLElement | null) {
    if (!node) {
        return;
    }
    const others = [...(node.parentElement?.children ?? [])].filter((each) => each !== node);
    const delay = NEARLY_GONE * Math.max(0, ...others.map(opacityOf));
    dissolve(node, { delay, from: 0, to: 1 });
}

/** An amount is nearly gone before its next value shows. Rolling or overlapping digits would read as a third amount. */
export function ChangingAmount({ align = "start", children: text }: Look & { children: string }) {
    const [{ changed, layers, shown }, setState] = useState({ changed: false, layers: [text], shown: text });
    if (shown !== text) {
        // An amount that comes back while it is still leaving turns around where it is.
        setState({ changed: true, layers: layers.includes(text) ? layers : [...layers, text], shown: text });
    }
    const leave = (node: HTMLElement | null) => {
        const gone = node?.textContent;
        if (node) {
            dissolve(node, {
                onEnd: () =>
                    setState((state) => ({
                        ...state,
                        layers: state.layers.filter((each) => each === state.shown || each !== gone),
                    })),
                to: 0,
            });
        }
    };
    return (
        <span className="relative inline-block">
            {layers.map((each) => {
                const current = each === shown;
                const fade = current ? enter : leave;
                return (
                    <span
                        aria-hidden={current ? undefined : true}
                        className={cn("inline-block", !current && "absolute top-0 w-max", !current && EDGE[align])}
                        key={each}
                        ref={changed ? fade : undefined}
                    >
                        {each}
                    </span>
                );
            })}
        </span>
    );
}

export function ChangingMoney({
    align,
    currency,
    sign = "auto",
    value,
}: Look & {
    currency: string;
    sign?: "always" | "auto";
    value: number;
}) {
    const { money } = useDisplayFormat();
    return <ChangingAmount align={align}>{money(value, currency, sign)}</ChangingAmount>;
}
