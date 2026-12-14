import ArrowDownLeft01Icon from "@hugeicons/core-free-icons/ArrowDownLeft01Icon";
import Calendar01Icon from "@hugeicons/core-free-icons/Calendar01Icon";
import PiggyBankIcon from "@hugeicons/core-free-icons/PiggyBankIcon";
import Wallet01Icon from "@hugeicons/core-free-icons/Wallet01Icon";
import { useContext } from "react";
import { useIntlayer } from "react-intlayer";

import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { daysBetween } from "@/lib/ledger";
import { LedgerSettingsContext } from "@/lib/ledger-settings";

import { InsightsTabs } from "./bar";
import { CashFlowCard } from "./cash-flow";
import { useInsightsFormat } from "./format";
import { insightsModel } from "./model";
import type { InsightsModel } from "./model";
import { MeasureStrip } from "./parts";
import type { Measure } from "./parts";
import { AccountsChip, PeriodChip } from "./phone/chips";
import { StandoutsCard } from "./standouts";
import { ChangesCard, IncomeSpendingCard, MonthsCard, NetWorthCard } from "./trends";

function useHeadline({ closed, comparison, flow, usual }: InsightsModel) {
    const { headline } = useIntlayer("dashboard-insights");
    const { filters, ledger } = useDashboard();
    const fmt = useInsightsFormat(ledger);
    const values = { amount: fmt.amount(flow.spent), period: fmt.periodName(filters.period) };
    const sentence = () => {
        if (flow.spent === 0) {
            return headline.nothing({ period: values.period }).value;
        }
        if (comparison === null) {
            return (closed ? headline.plain : headline.soFarPlain)(values).value;
        }
        if (comparison.kind === "asUsual") {
            return (closed ? headline.asUsual : headline.soFarAsUsual)(values).value;
        }
        // Same precision as the Overview's chip for the same comparison; the kind still comes from the rounded percent.
        const percent = fmt.percentNumber((flow.spent - (usual?.total ?? 0)) / (usual?.total ?? 1));
        if (comparison.kind === "more") {
            return (closed ? headline.more : headline.soFarMore)({ ...values, percent }).value;
        }
        return (closed ? headline.less : headline.soFarLess)({ ...values, percent }).value;
    };
    return { amount: values.amount, sentence: sentence() };
}

const HEADLINE = "text-app-figure mt-3 font-medium tracking-tight text-balance";
const CLAUSE = ", ";

// Each clause wraps as its own block, so the line breaks at the comma before it breaks inside a clause.
function Headline({ model }: { model: InsightsModel }) {
    const { amount, sentence } = useHeadline(model);
    const [before, after] = sentence.split(amount);
    if (after === undefined) {
        return <h2 className={HEADLINE}>{sentence}</h2>;
    }
    const [lead, ...verdict] = after.split(CLAUSE);
    const figure = <span className="dash-figure">{amount}</span>;
    if (verdict.length === 0) {
        return (
            <h2 className={HEADLINE}>
                {before}
                {figure}
                {lead}
            </h2>
        );
    }
    return (
        <h2 className={HEADLINE}>
            <span className="inline-block">
                {before}
                {figure}
                {`${lead},`}
            </span>{" "}
            <span className="inline-block">{verdict.join(CLAUSE)}</span>
        </h2>
    );
}

export function InsightsScreen({ model }: { model: InsightsModel }) {
    const { filters, ledger } = useDashboard();
    const { incomeTracking } = useContext(LedgerSettingsContext);
    const { add, nav } = useIntlayer("dashboard");
    const { measures } = useIntlayer("dashboard-insights");
    const fmt = useInsightsFormat(ledger);
    const quiet = model.flow.income === 0 && model.flow.spent === 0;
    const { income, kept, spent } = model.flow;
    const through = filters.period.to < ledger.today ? filters.period.to : ledger.today;
    const days = Math.max(daysBetween(filters.period.from, through) + 1, 1);
    const figures: Measure[] = [
        {
            gauge: incomeTracking && income > 0 ? spent / income : null,
            icon: Wallet01Icon,
            label: measures.spent,
            tone: "spend",
            value: fmt.amount(spent),
        },
    ];
    if (incomeTracking) {
        figures.push(
            {
                icon: ArrowDownLeft01Icon,
                label: measures.income,
                tone: "income",
                value: fmt.amount(income),
            },
            {
                gauge: income > 0 ? Math.max(kept, 0) / income : null,
                icon: PiggyBankIcon,
                label: measures.kept,
                tone: "kept",
                value: fmt.amount(kept),
            }
        );
    }
    figures.push({
        icon: Calendar01Icon,
        label: measures.byDay,
        value: fmt.amount(spent / days),
    });
    return (
        <main className="@container min-w-0 px-4 pt-1 pb-5 sm:px-6">
            <h1 className="sr-only">{nav.insights}</h1>
            <InsightsTabs />
            <div className="mt-3 flex flex-wrap gap-2">
                <PeriodChip />
                <AccountsChip quiet={quiet} />
            </div>
            {ledger.rows.length === 0 ? (
                <p className="text-muted-foreground text-app-body py-4">{add.hint}</p>
            ) : (
                <>
                    <Headline model={model} />
                    <div className="mt-3.5">
                        <MeasureStrip measures={figures} />
                    </div>
                    <div className="mt-4 flex flex-col gap-4">
                        <StandoutsCard model={model} />
                        <CashFlowCard model={model} />
                        <div className="grid grid-cols-1 gap-4 @2xl:grid-cols-2">
                            <ChangesCard model={model} />
                            <MonthsCard model={model} />
                            {incomeTracking ? <IncomeSpendingCard model={model} /> : null}
                            <NetWorthCard model={model} />
                        </div>
                    </div>
                </>
            )}
        </main>
    );
}

export function PhoneInsights() {
    const dashboard = useDashboard();
    const model = insightsModel(dashboard);
    return <InsightsScreen model={model} />;
}
