import { Link } from "@tanstack/react-router";
import { useIntlayer } from "react-intlayer";

import { Button } from "@/components/ui/button";

export function useLeftOutText() {
    const { leftOut } = useIntlayer("dashboard-ledger");
    return (count: number) => (count === 1 ? leftOut.one : leftOut.many({ count: String(count) })).value;
}

/** Says that the totals below leave out amounts no exchange rate converts. */
export function LeftOutNote({ count }: { count: number }) {
    const { leftOut } = useIntlayer("dashboard-ledger");
    const text = useLeftOutText();
    if (count === 0) {
        return null;
    }
    return (
        <div className="border-app-rule flex min-h-11 items-center justify-between gap-3 border-b py-2">
            <p className="text-app-danger-text text-app-label min-w-0 wrap-anywhere">{text(count)}</p>
            <Button
                className="shrink-0"
                nativeButton={false}
                render={<Link to="/settings/currency" />}
                size="sm"
                variant="outline"
            >
                {leftOut.viewRates}
            </Button>
        </div>
    );
}
