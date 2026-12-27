import { BudgetFlowsProvider } from "@/components/dashboard/budgets/budget-flows";
import { leftOutOf } from "@/components/dashboard/budgets/model";
import { LeftOutNote } from "@/components/dashboard/left-out-note";
import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { leftOutBetween, partsBetween } from "@/lib/dashboard-series-ledger";
import { priorSlice } from "@/lib/dashboard-series-period";

import { Budgets } from "./budgets";
import { CategoriesPanel } from "./categories";
import { HomeHeader } from "./header";
import { HomeHero, VersusStrip } from "./hero";
import { rangeBudgets, setupState } from "./model";
import { PaceChart } from "./pace-chart";
import { RecapOfferRow } from "./recap-offer";
import { viewRows } from "./rows";
import { SetupHero } from "./setup";
import { Transactions } from "./transactions";
import { Upcoming } from "./upcoming";

export function DashboardHome() {
    const { filters, ledger } = useDashboard();
    const setup = setupState(ledger);
    // A category filter narrows what's listed, not whether the period has anything in it.
    const quiet =
        setup === null &&
        viewRows(
            { ...ledger.spending, transfers: ledger.transfers },
            { accounts: filters.accounts, categories: [], period: filters.range },
            "newest"
        ).length === 0;
    const showPace =
        !setup ||
        partsBetween(
            ledger,
            filters,
            filters.range.from,
            filters.range.to < ledger.today ? filters.range.to : ledger.today,
            false
        ).some((row) => row.amount > 0 && (filters.categories.length === 0 || filters.categories.includes(row.topId)));
    return (
        <BudgetFlowsProvider>
            <main className="@container flex min-w-0 flex-col gap-5 px-4 pt-4 pb-8 lg:px-6 lg:pt-[22px]">
                <HomeHeader quiet={quiet} setup={setup} />
                <LeftOutNote
                    count={leftOutOf(
                        [...rangeBudgets(ledger, filters.range).values()],
                        leftOutBetween(
                            ledger,
                            filters,
                            filters.range,
                            priorSlice(filters.range, ledger.today, ledger.firstDayOfMonth)
                        )
                    )}
                />
                <RecapOfferRow />
                {setup ? <SetupHero setup={setup} /> : <HomeHero quiet={quiet} />}
                {showPace ? <PaceChart quiet={quiet} /> : null}
                <VersusStrip />
                <div className="border-app-rule grid min-w-0 grid-cols-1 items-start gap-x-10 gap-y-6 border-t pt-6 @4xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
                    <Transactions quiet={quiet} setup={setup} />
                    <div className="flex min-w-0 flex-col gap-5">
                        <CategoriesPanel setup={setup} />
                        <Upcoming />
                    </div>
                </div>
                <div className="border-app-rule border-t pt-6">
                    <Budgets setup={setup} />
                </div>
            </main>
        </BudgetFlowsProvider>
    );
}
