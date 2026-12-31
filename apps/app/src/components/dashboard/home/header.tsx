import Add01Icon from "@hugeicons/core-free-icons/Add01Icon";
import { HugeiconsIcon } from "@hugeicons/react";
import { useState } from "react";
import { useIntlayer } from "react-intlayer";

import { useAccountFlows } from "@/components/dashboard/accounts/flows";
import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { PeriodLink } from "@/components/dashboard/shell/period-link";
import { StatusBars } from "@/components/dashboard/shell/status-bars";
import { Button } from "@/components/ui/button";
import { openAccounts } from "@/lib/dashboard-series-ledger";

import { AccountFilter, CategoryFilter } from "./filter-bar";
import type { SetupState } from "./model";

function Dot() {
    return (
        <span aria-hidden className="text-app-muted text-app-label">
            ·
        </span>
    );
}

export function HomeHeader({ quiet, setup }: { quiet: boolean; setup: SetupState | null }) {
    const { ledger } = useDashboard();
    const { add } = useIntlayer("dashboard");
    const { pace } = useIntlayer("dashboard-home");
    const { open } = useAccountFlows();
    const [row, setRow] = useState<HTMLDivElement | null>(null);
    const showAccounts = setup === null && openAccounts(ledger.books).length > 1;
    return (
        <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2" ref={setRow}>
                <h1 className="text-app-compact hidden font-semibold @4xl:block">{pace.title}</h1>
                <div className="flex w-full min-w-0 items-center justify-between gap-3 @4xl:ms-auto @4xl:w-auto">
                    <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1 @4xl:flex-none">
                        <PeriodLink anchor={row} className="text-app-label" />
                        {setup === null ? (
                            <>
                                {showAccounts ? (
                                    <>
                                        <Dot />
                                        <AccountFilter anchor={row} quiet={quiet} />
                                    </>
                                ) : null}
                                <Dot />
                                <CategoryFilter anchor={row} />
                            </>
                        ) : null}
                    </div>
                    <Button
                        className="bg-primary text-primary-foreground hover:bg-primary/90 hover:text-primary-foreground shadow-(--shadow-app-tint) @max-4xl:h-9 @max-4xl:w-9 @max-4xl:px-0"
                        onClick={() => open({ kind: "entry" })}
                        type="button"
                    >
                        <HugeiconsIcon icon={Add01Icon} strokeWidth={1.5} />
                        <span className="@max-4xl:sr-only">{add.entry}</span>
                    </Button>
                </div>
            </div>
            <StatusBars />
        </div>
    );
}
