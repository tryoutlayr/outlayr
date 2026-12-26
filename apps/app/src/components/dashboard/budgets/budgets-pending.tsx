import { useLocation } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { useIntlayer } from "react-intlayer";

import { Sampled, useSample } from "@/components/dashboard/shell/sampled";

import { BudgetDetailScreen } from "./budget-detail";
import { BudgetsBody } from "./budgets-screen";
import { PlanMonthScreen } from "./plan-month";
import { PlanYearScreen } from "./plan-year";

const PLAN_MONTH = /^\/budgets\/plan\/(\d{4}-(?:0[1-9]|1[0-2]))/u;
const PLAN = /^\/budgets\/plan\/?$/u;
const DETAIL = /^\/budgets\/[^/]+/u;
const NO_SEARCH = {};
const STAY = () => undefined;

export function BudgetsPending() {
    const { loadingLabel } = useIntlayer("dashboard");
    const sample = useSample();
    const path = useLocation({ select: (location) => location.pathname });
    const month = PLAN_MONTH.exec(path)?.[1];
    const first = sample.ledger.books.budgets.find((row) => row.deletedAt === null && row.categoryId !== null);
    let screen: ReactNode;
    if (month) {
        screen = <PlanMonthScreen month={month} />;
    } else if (PLAN.test(path)) {
        screen = <PlanYearScreen />;
    } else if (DETAIL.test(path) && first?.categoryId) {
        screen = <BudgetDetailScreen categoryId={first.categoryId} />;
    } else {
        screen = <BudgetsBody search={NO_SEARCH} setSearch={STAY} />;
    }
    return (
        <Sampled label={loadingLabel.value} sample={sample}>
            {screen}
        </Sampled>
    );
}
