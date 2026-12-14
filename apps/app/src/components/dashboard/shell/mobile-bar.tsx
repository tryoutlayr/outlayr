import Add01Icon from "@hugeicons/core-free-icons/Add01Icon";
import Search01Icon from "@hugeicons/core-free-icons/Search01Icon";
import SidebarLeftIcon from "@hugeicons/core-free-icons/SidebarLeftIcon";
import { HugeiconsIcon } from "@hugeicons/react";
import { useLocation } from "@tanstack/react-router";
import { Button } from "panelui-web/button";
import type { ReactNode } from "react";
import { useIntlayer } from "react-intlayer";

import { useOpenFlow } from "@/components/dashboard/accounts/flows";
import { IconButton } from "@/components/ui/icon-button";
import { Sidebar } from "@/components/ui/sidebar";

import { AccountSheet } from "./account-menu";
import { setPaletteOpen } from "./palette-open";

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
    const { add, nav } = useIntlayer("dashboard");
    const openFlow = useOpenFlow();
    const title = useSectionTitle();
    return (
        <header className="dash-mobile-bar bg-app-bg sticky top-0 z-20 flex items-center gap-0.5 lg:hidden">
            <Sidebar.Trigger
                collapseLabel={nav.close.value}
                expandLabel={nav.open.value}
                render={<Button size="icon-lg" variant="ghost" />}
            >
                <HugeiconsIcon icon={SidebarLeftIcon} strokeWidth={1.6} />
            </Sidebar.Trigger>
            {/* Names the section; the page under it owns the h1. */}
            <p className="text-app-compact min-w-0 flex-1 truncate font-semibold">{title}</p>
            {/* Below 360px the title needs this slot; Search stays first in the drawer and on ⌘K. */}
            <IconButton
                className="text-muted-foreground max-[360px]:hidden"
                icon={Search01Icon}
                label={nav.search.value}
                onClick={() => setPaletteOpen(true)}
                size="lg"
            />
            <AccountSheet />
            <IconButton
                icon={Add01Icon}
                label={add.entry.value}
                onClick={() => openFlow({ kind: "entry" })}
                size="lg"
                variant="default"
            />
        </header>
    );
}
