import { useState } from "react";

import { useDisplayFormat } from "@/lib/ledger-settings";
import { cn } from "@/lib/utils";

interface Look {
    align?: "end" | "start";
}

/** An amount fades out before its next value fades in. Rolling or overlapping digits would read as a third amount. */
export function ChangingAmount({ align = "start", children: text }: Look & { children: string }) {
    const [shown, setShown] = useState(text);
    const [leaving, setLeaving] = useState<string | null>(null);
    if (shown !== text) {
        setLeaving(shown);
        setShown(text);
    }
    return (
        <span className="relative inline-block">
            {leaving === null ? null : (
                <span
                    aria-hidden
                    className={cn("app-money-out absolute top-0", align === "end" ? "end-0" : "start-0")}
                    key={`out-${leaving}`}
                    onAnimationEnd={() => setLeaving(null)}
                >
                    {leaving}
                </span>
            )}
            <span className={cn("inline-block", leaving !== null && "app-money-in")} key={text}>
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
