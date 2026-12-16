import Invoice01Icon from "@hugeicons/core-free-icons/Invoice01Icon";
import { HugeiconsIcon } from "@hugeicons/react";
import { useIntlayer } from "react-intlayer";

import { Button } from "@/components/ui/button";

interface BatchBarProps {
    accounts: string;
    count: number;
    date: string;
    name: string;
    onClear: () => void;
}

/** An import stays a named batch above the list until its filters are cleared. */
export function BatchBar({ accounts, count, date, name, onClear }: BatchBarProps) {
    const { group, page } = useIntlayer("dashboard-ledger");
    const { clearFilters } = useIntlayer("dashboard-transactions");
    return (
        <div className="flex min-h-[42px] min-w-0 shrink-0 items-center gap-x-3 border-b py-1.5">
            <span className="text-app-label text-app-ink flex min-w-0 items-center gap-2 font-medium">
                <HugeiconsIcon
                    className="text-muted-foreground shrink-0"
                    icon={Invoice01Icon}
                    size={16}
                    strokeWidth={1.8}
                />
                {page.import}
            </span>
            <span aria-hidden className="bg-border h-4 w-px shrink-0" />
            <span className="text-app-label text-app-ink min-w-0 truncate">
                {accounts === "" ? name : `${accounts} · ${name}`}
            </span>
            <span aria-hidden className="bg-border h-4 w-px shrink-0" />
            <span className="text-muted-foreground text-app-caption shrink-0 font-mono tabular-nums">{date}</span>
            <span className="text-muted-foreground text-app-caption ms-auto shrink-0 font-mono tabular-nums">
                {count === 1 ? group.entry : group.entries({ count: String(count) })}
            </span>
            <Button
                className="text-app-label h-8 shrink-0 px-2 font-normal"
                onClick={onClear}
                type="button"
                variant="outline"
            >
                {clearFilters}
            </Button>
        </div>
    );
}
