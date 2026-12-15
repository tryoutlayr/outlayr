import { useLocation } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { useIntlayer } from "react-intlayer";

import { SidebarTrigger } from "@/components/ui/sidebar";

import { AccountSheet, NotificationsBell } from "./account-menu";

/** The section the route belongs to, for the bar that names the page. */
export function useSectionTitle() {
    const { account, nav } = useIntlayer("dashboard");
    const page = useLocation({ select: (location) => location.pathname.split("/")[1] });
    let title: ReactNode = nav.dashboard;
    if (page === "insights") {
        title = nav.insights;
    } else if (page === "accounts") {
        title = nav.accounts;
    } else if (page === "transactions") {
        title = nav.transactions;
    } else if (page === "recurring") {
        title = nav.recurring;
    } else if (page === "rules") {
        title = nav.rules;
    } else if (page === "goals") {
        title = nav.goals;
    } else if (page === "budgets") {
        title = nav.budgets;
    } else if (page === "debts") {
        title = nav.debts;
    } else if (page === "installments") {
        title = nav.installments;
    } else if (page === "import") {
        title = nav.import;
    } else if (page === "settings") {
        title = account.settings;
    }
    return title;
}

export function MobileBar() {
    const { nav } = useIntlayer("dashboard");
    return (
        <header className="dash-mobile-bar bg-app-page sticky top-0 z-20 flex items-center gap-0.5 lg:hidden">
            <SidebarTrigger className="text-muted-foreground hover:text-app-ink size-11" label={nav.open.value} />
            <div className="ms-auto flex items-center gap-0.5">
                <NotificationsBell />
                <AccountSheet />
            </div>
        </header>
    );
}
