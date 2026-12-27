import { useState } from "react";

import { useDisplayFormat } from "@/lib/ledger-settings";
import { cn } from "@/lib/utils";

interface Look {
    align?: "end" | "start";
}

/** An amount fades out before its next value fades in. Rolling or overlapping digits would read as a third amount. */
export function ChangingAmount({ align = "start", children: text }: Look & { children: string }) {
    const [{ changed, leaving, shown }, setState] = useState({ changed: false, leaving: "", shown: text });
    if (shown !== text) {
        // While the first amount is still leaving, the one in between has not been seen, and never needs to be.
        setState({ changed: true, leaving: leaving || shown, shown: text });
    }
    return (
        <span className="relative inline-block">
            {leaving ? (
                <span
                    aria-hidden
                    className={cn("app-money-out absolute top-0", align === "end" ? "end-0" : "start-0")}
                    onAnimationEnd={() => setState((state) => ({ ...state, leaving: "" }))}
                >
                    {leaving}
                </span>
            ) : null}
            <span className={cn("inline-block", changed && "app-money-in")} key={text}>
                {text}
            </span>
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
