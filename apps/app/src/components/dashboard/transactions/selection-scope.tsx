import { useIntlayer, useLocale } from "react-intlayer";

import { Button } from "@/components/ui/button";

export interface SelectionScopeProps {
    count: number;
    matchCount: number;
    net: string;
    onSelectAll: () => void;
    onSelectPage: () => void;
    hasUnselectedOnPage: boolean;
}

/** What the checked set covers, shown in More before an action writes anything. */
export function SelectionScope({
    count,
    matchCount,
    net,
    onSelectAll,
    onSelectPage,
    hasUnselectedOnPage,
}: SelectionScopeProps) {
    const { selection } = useIntlayer("dashboard-ledger");
    const { pageSelect, selectMatches } = useIntlayer("dashboard-transaction-actions");
    const { locale } = useLocale();
    return (
        <div className="mt-2 flex shrink-0 flex-col gap-2 border-t pt-2">
            <span className="flex min-w-0 items-baseline justify-between gap-3">
                <span className="text-muted-foreground text-app-label">
                    {selection.across({ count: String(count) })}
                </span>
                <span className="text-app-label font-mono font-medium tabular-nums">{net}</span>
            </span>
            <span className="flex flex-wrap items-center gap-2">
                {hasUnselectedOnPage ? (
                    <Button
                        className="text-app-label h-8 px-2.5 font-normal"
                        onClick={onSelectPage}
                        type="button"
                        variant="outline"
                    >
                        {pageSelect}
                    </Button>
                ) : null}
                {count < matchCount ? (
                    <Button
                        className="text-app-label h-8 px-2.5 font-normal"
                        onClick={onSelectAll}
                        type="button"
                        variant="ghost"
                    >
                        {selectMatches({ count: matchCount.toLocaleString(locale) })}
                    </Button>
                ) : null}
            </span>
        </div>
    );
}
