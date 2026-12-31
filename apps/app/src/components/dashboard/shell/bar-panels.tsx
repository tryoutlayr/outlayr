import PlusSignIcon from "@hugeicons/core-free-icons/PlusSignIcon";
import { HugeiconsIcon } from "@hugeicons/react";
import { useOnMount } from "@outlayr/shared/lifecycle";
import { Link, useMatch } from "@tanstack/react-router";
import { useState } from "react";
import { useIntlayer } from "react-intlayer";

import { useOpenFlow } from "@/components/dashboard/accounts/flows";
import { importStore, useImportHistory } from "@/components/dashboard/import/store";
import { SECTIONS } from "@/components/dashboard/insights/shell/sections";
import { AccountTile } from "@/components/ledger/tiles";
import { warmOnIntent } from "@/lib/chunk-reload";
import { viewTransition } from "@/lib/motion";

import { useAccountRows } from "./account-rows";
import { PANEL_ROW, Panel, PanelLink, PanelMore, PanelRule, Waiting } from "./panel";

const SHOWN_ACCOUNTS = 8;

export function AccountsPanel({ onClose }: { onClose: () => void }) {
    const { filters, nav } = useIntlayer("dashboard");
    const { sidebarAccounts } = useIntlayer("dashboard-shell");
    const add = useIntlayer("dashboard-accounts").actions.addAccount;
    const openFlow = useOpenFlow();
    const rows = useAccountRows() ?? [];
    const all = <Link to="/accounts" viewTransition={viewTransition("push-left")} />;
    return (
        <Panel label={nav.accounts.value}>
            <PanelLink heading link={all}>
                {filters.allAccounts}
            </PanelLink>
            <PanelRule />
            {rows.length === 0 ? <p className="text-app-muted px-2.5 py-2">{sidebarAccounts.empty}</p> : null}
            {rows.slice(0, SHOWN_ACCOUNTS).map(({ figure, id, look, name, title }) => (
                <PanelLink
                    aside={figure}
                    key={id}
                    lead={<AccountTile account={look} size="sm" />}
                    link={
                        <Link
                            params={{ accountId: id }}
                            to="/accounts/$accountId"
                            viewTransition={viewTransition("push-left")}
                        />
                    }
                    title={title}
                >
                    {name}
                </PanelLink>
            ))}
            <PanelMore count={rows.length - SHOWN_ACCOUNTS} link={all} />
            <PanelRule />
            <button
                className={`${PANEL_ROW} font-medium`}
                onClick={() => {
                    onClose();
                    openFlow({ kind: "create", type: "bank" });
                }}
                type="button"
            >
                <HugeiconsIcon icon={PlusSignIcon} size={16} strokeWidth={1.75} />
                {add}
            </button>
        </Panel>
    );
}

const loadPlanBudgets = () => import("./plan-budgets");

/** Until the budget model's chunk lands the panel lists its pages, and the lines join in place. */
function usePlanBudgets() {
    const [chunk, setChunk] = useState<Awaited<ReturnType<typeof loadPlanBudgets>> | null>(null);
    useOnMount(() => warmOnIntent(async () => setChunk(await loadPlanBudgets())));
    return chunk;
}

export function PlanPanel({ due }: { due: number }) {
    const { nav } = useIntlayer("dashboard");
    const budgets = usePlanBudgets();
    return (
        <Panel label={nav.plan.value}>
            {budgets ? (
                <budgets.PlanBudgets />
            ) : (
                <PanelLink heading link={<Link to="/budgets" />}>
                    {nav.budgets}
                </PanelLink>
            )}
            <PanelRule />
            <PanelLink link={<Link to="/goals" />}>{nav.goals}</PanelLink>
            <PanelLink
                aside={due > 0 ? <Waiting>{nav.due({ count: String(due) })}</Waiting> : null}
                link={<Link to="/recurring" />}
            >
                {nav.recurring}
            </PanelLink>
            <PanelLink link={<Link to="/debts" />}>{nav.debts}</PanelLink>
            <PanelLink link={<Link to="/installments" />}>{nav.installments}</PanelLink>
        </Panel>
    );
}

export function InsightsPanel() {
    const { nav } = useIntlayer("dashboard");
    const { tabs } = useIntlayer("dashboard-insights-bar");
    return (
        <Panel label={nav.insights.value}>
            {SECTIONS.map(({ id, to }) => (
                <PanelLink heading={id === "overview"} key={id} link={<Link to={to} />}>
                    {tabs[id]}
                </PanelLink>
            ))}
        </Panel>
    );
}

export function ToolsPanel() {
    const { account, nav } = useIntlayer("dashboard");
    const userId = useMatch({
        from: "/_account/_app",
        select: (match) => match.loaderData?.userId,
        shouldThrow: false,
    });
    const last = useImportHistory(userId ? importStore(userId) : null).find((record) => record.undoneAt === null);
    return (
        <Panel label={nav.tools.value}>
            <PanelLink
                aside={last ? <span className="text-app-muted block max-w-32 truncate">{last.name}</span> : null}
                link={<Link to="/import" />}
            >
                {nav.import}
            </PanelLink>
            <PanelLink link={<Link to="/rules" />}>{nav.rules}</PanelLink>
            <PanelLink link={<Link to="/settings" />}>{account.settings}</PanelLink>
        </Panel>
    );
}
