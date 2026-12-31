import { Link } from "@tanstack/react-router";
import { useContext, useDeferredValue } from "react";
import { useIntlayer } from "react-intlayer";

import { budgetsOverview, headline } from "@/components/dashboard/budgets/model";
import type { BudgetLine } from "@/components/dashboard/budgets/model";
import { useCategoryName } from "@/components/dashboard/home/format";
import type { Ledger } from "@/lib/dashboard-series-ledger";
import { periodKeyOf, periodOf } from "@/lib/dashboard-series-period";
import { useDisplayFormat, useMetaValue } from "@/lib/ledger-settings";
import { cn } from "@/lib/utils";

import { DashboardContext } from "./dashboard";
import { PanelLink, PanelMore } from "./panel";

const SHOWN = 6;
const HIDDEN = "•••";

/** This month's budgets, the closest to their limit first. A chunk of its own, because it brings the budget model. */
export function PlanBudgets() {
    const ledger = useDeferredValue(useContext(DashboardContext)?.ledger);
    return ledger ? <Lines ledger={ledger} /> : <Heading />;
}

function Heading({ aside }: { aside?: string }) {
    const { nav } = useIntlayer("dashboard");
    return (
        <PanelLink aside={aside} heading link={<Link to="/budgets" />}>
            {nav.budgets}
        </PanelLink>
    );
}

function Lines({ ledger }: { ledger: Ledger }) {
    const { bar } = useIntlayer("dashboard-shell");
    const { status } = useIntlayer("dashboard-budgets");
    const categoryName = useCategoryName();
    const { money } = useDisplayFormat();
    const hidden = useMetaValue("hideAmounts") === "true";
    const { currency, firstDayOfMonth, today } = ledger;
    const overview = budgetsOverview(ledger, periodOf(periodKeyOf(today, firstDayOfMonth), firstDayOfMonth));
    const { lines, overall } = overview;
    const total = headline(overview);
    const amount = (value: number) => (hidden ? HIDDEN : money(value, currency));
    const say = (left: number, over: boolean) =>
        over ? status.over({ amount: amount(-left) }).value : bar.left({ amount: amount(Math.max(left, 0)) }).value;
    const figureOf = ({ standing: { overBudget, ownLimit, remaining } }: BudgetLine) => {
        // No rate converts this limit, so what is left of it is unknown.
        if (ownLimit) {
            return hidden ? HIDDEN : money(ownLimit.amount, ownLimit.currency);
        }
        return say(remaining, overBudget);
    };
    if (lines.length === 0 && !overall) {
        return <Heading />;
    }
    return (
        <>
            <Heading aside={total.known ? say(total.left, total.over) : undefined} />
            {lines.slice(0, SHOWN).map((line) => (
                <PanelLink
                    aside={
                        <span className={cn(line.standing.overBudget && "text-app-danger-text")}>{figureOf(line)}</span>
                    }
                    key={line.id}
                    lead={
                        <span
                            aria-hidden="true"
                            className="mx-1 size-2 shrink-0 rounded-full"
                            style={{ background: line.color }}
                        />
                    }
                    link={<Link params={{ categoryId: line.categoryId ?? "" }} to="/budgets/$categoryId" />}
                >
                    {line.customName ?? categoryName({ id: line.categoryId ?? line.id, name: line.categoryName })}
                </PanelLink>
            ))}
            <PanelMore count={lines.length - SHOWN} link={<Link to="/budgets" />} />
        </>
    );
}
