import { BudgetFlowsProvider } from "@/components/dashboard/budgets/budget-flows";
import { useDashboard } from "@/components/dashboard/shell/dashboard";

import { Budgets } from "./budgets";
import { COMPACT, PANEL } from "./card-frame";
import { HomeHeader } from "./header";
import { SpentHero } from "./hero";
import { KpiGroup } from "./kpi-group";
import { setupState } from "./model";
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
        viewRows(ledger, { accounts: filters.accounts, categories: [], period: filters.range }, "newest").length === 0;
    return (
        <BudgetFlowsProvider>
            <main className="@container flex min-w-0 flex-col gap-4.5 px-4 pt-4 pb-6 lg:px-6 lg:pt-[22px]">
                <HomeHeader quiet={quiet} setup={setup} />
                <RecapOfferRow />
                {setup ? <SetupHero setup={setup} /> : <KpiGroup quiet={quiet} />}
                <SpentHero quiet={quiet} setup={setup} />
                <div className="grid min-w-0 grid-cols-1 items-start gap-4 @4xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
                    <Transactions quiet={quiet} setup={setup} />
                    <section className={`${PANEL} ${COMPACT} divide-app-rule divide-y`}>
                        <Upcoming />
                        <Budgets setup={setup} />
                    </section>
                </div>
            </main>
        </BudgetFlowsProvider>
    );
}
