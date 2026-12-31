import PlusSignIcon from "@hugeicons/core-free-icons/PlusSignIcon";
import { HugeiconsIcon } from "@hugeicons/react";
import { Link } from "@tanstack/react-router";
import { useIntlayer } from "react-intlayer";

import { useOpenFlow } from "@/components/dashboard/accounts/flows";
import { AccountTile } from "@/components/ledger/tiles";
import {
    SidebarGroup,
    SidebarGroupAction,
    SidebarGroupContent,
    SidebarGroupLabel,
    SidebarMenu,
    SidebarMenuButton,
    SidebarMenuItem,
    useSidebar,
} from "@/components/ui/sidebar";
import { viewTransition } from "@/lib/motion";

import { useAccountRows } from "./account-rows";

const ROWS = 3;

export function SidebarAccounts() {
    const copy = useIntlayer("dashboard-shell").sidebarAccounts;
    const add = useIntlayer("dashboard-accounts").actions.addAccount;
    const openFlow = useOpenFlow();
    const { setOpenMobile } = useSidebar();
    const close = () => setOpenMobile(false);
    const rows = useAccountRows();
    if (!rows) {
        return null;
    }
    const hidden = rows.length - ROWS;
    const shown = rows.slice(0, ROWS);
    return (
        <SidebarGroup className="px-4 pt-3 pb-3">
            <SidebarGroupLabel
                className="hover:text-sidebar-foreground h-8 gap-1 px-2 transition-colors"
                render={
                    <Link
                        activeOptions={{ exact: true }}
                        onClick={close}
                        to="/accounts"
                        viewTransition={viewTransition("push-left")}
                    />
                }
            >
                {copy.label}
            </SidebarGroupLabel>
            <SidebarGroupAction
                aria-label={add.value}
                className="app-add top-4 right-3"
                onClick={() => {
                    close();
                    openFlow({ kind: "create", type: "bank" });
                }}
                type="button"
            >
                <HugeiconsIcon icon={PlusSignIcon} size={15} strokeWidth={1.75} />
            </SidebarGroupAction>
            <SidebarGroupContent>
                {shown.length === 0 ? (
                    <p className="text-sidebar-foreground/55 text-app-caption px-2 pt-1 pb-1.5">{copy.empty}</p>
                ) : (
                    <SidebarMenu className="app-accounts-in mt-1 gap-0">
                        {shown.map((account) => (
                            <SidebarMenuItem key={account.id}>
                                <SidebarMenuButton
                                    className="h-8 gap-2 px-2"
                                    title={account.title}
                                    onClick={close}
                                    render={
                                        <Link
                                            params={{ accountId: account.id }}
                                            to="/accounts/$accountId"
                                            viewTransition={viewTransition("push-left")}
                                        />
                                    }
                                >
                                    <AccountTile account={account.look} size="sm" />
                                    <span className="text-sidebar-foreground text-app-body min-w-0 flex-1 truncate font-normal">
                                        {account.name}
                                    </span>
                                    <span className="dash-figure text-sidebar-foreground/75 text-app-caption ms-auto shrink-0 text-right whitespace-nowrap">
                                        {account.figure}
                                    </span>
                                </SidebarMenuButton>
                            </SidebarMenuItem>
                        ))}
                        {hidden > 0 ? (
                            <SidebarMenuItem>
                                <SidebarMenuButton
                                    className="text-sidebar-foreground/55 hover:text-sidebar-foreground text-app-caption h-7 px-2"
                                    onClick={close}
                                    render={<Link to="/accounts" viewTransition={viewTransition("push-left")} />}
                                >
                                    <span>{copy.more({ count: String(hidden) })}</span>
                                </SidebarMenuButton>
                            </SidebarMenuItem>
                        ) : null}
                    </SidebarMenu>
                )}
            </SidebarGroupContent>
        </SidebarGroup>
    );
}
