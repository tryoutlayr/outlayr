import ArrowDown01Icon from "@hugeicons/core-free-icons/ArrowDown01Icon";
import Cancel01Icon from "@hugeicons/core-free-icons/Cancel01Icon";
import Search01Icon from "@hugeicons/core-free-icons/Search01Icon";
import { HugeiconsIcon } from "@hugeicons/react";
import type { IconSvgElement } from "@hugeicons/react";
import { useWhen } from "@outlayr/shared/lifecycle";
import { Link, useLocation, useRouter } from "@tanstack/react-router";
import { useState } from "react";
import type { ReactNode } from "react";
import { useIntlayer } from "react-intlayer";

import {
    ACTIVE_ICON_STROKE,
    AccountsActiveIcon,
    AccountsIcon,
    BudgetsActiveIcon,
    BudgetsIcon,
    DashboardActiveIcon,
    DashboardIcon,
    DebtsActiveIcon,
    DebtsIcon,
    GoalsActiveIcon,
    GoalsIcon,
    ImportActiveIcon,
    ImportIcon,
    InsightsActiveIcon,
    InsightsIcon,
    InstallmentsActiveIcon,
    InstallmentsIcon,
    RecurringActiveIcon,
    RecurringIcon,
    RulesActiveIcon,
    RulesIcon,
    SettingsIcon,
    SettingsActiveIcon,
    TransactionsActiveIcon,
    TransactionsIcon,
} from "#nav-icons";
import { ProfileSwitcher } from "@/components/dashboard/profile/switcher";
import { LogoMark } from "@/components/logo-mark";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Kbd } from "@/components/ui/kbd";
import {
    Sidebar as NavSidebar,
    SidebarContent,
    SidebarFooter,
    SidebarGroup,
    SidebarGroupContent,
    SidebarGroupLabel,
    SidebarHeader,
    SidebarMenu,
    SidebarMenuBadge,
    SidebarMenuButton,
    SidebarMenuItem,
    SidebarSeparator,
    SidebarTrigger,
    useSidebar,
} from "@/components/ui/sidebar";
import { cn } from "@/lib/utils";

import { UserMenu } from "./account-menu";
import { useNotices } from "./notifications";
import { setPaletteOpen } from "./palette-open";
import { usePhoneTabs } from "./phone-tabs";
import { useReviewCount } from "./review-count";
import { SidebarAccounts } from "./sidebar-accounts";
import { SidebarHighlight } from "./sidebar-highlight";

type Path =
    | "/"
    | "/accounts"
    | "/budgets"
    | "/debts"
    | "/goals"
    | "/import"
    | "/installments"
    | "/insights"
    | "/recurring"
    | "/rules"
    | "/settings"
    | "/transactions";

function Destination({
    activeIcon,
    badge = null,
    icon,
    label,
    to,
}: {
    activeIcon: IconSvgElement;
    badge?: string | null;
    icon: IconSvgElement;
    label: string;
    to: Path;
}) {
    const active = useLocation({
        select: ({ pathname }) => (to === "/" ? pathname === "/" : pathname === to || pathname.startsWith(`${to}/`)),
    });
    const { setOpenMobile } = useSidebar();
    return (
        <SidebarMenuItem>
            <SidebarMenuButton
                isActive={active}
                onClick={() => setOpenMobile(false)}
                render={<Link to={to} />}
                tooltip={label}
            >
                <HugeiconsIcon
                    icon={active ? activeIcon : icon}
                    size={20}
                    strokeWidth={active ? ACTIVE_ICON_STROKE : 1.6}
                />
                <span>{label}</span>
            </SidebarMenuButton>
            {badge ? <SidebarMenuBadge key={badge}>{badge}</SidebarMenuBadge> : null}
        </SidebarMenuItem>
    );
}

function TransactionsDestination() {
    const { nav } = useIntlayer("dashboard");
    const active = useLocation({
        select: ({ pathname }) => pathname === "/transactions" || pathname.startsWith("/transactions/"),
    });
    const { setOpenMobile } = useSidebar();
    const toReview = useReviewCount();
    const { review } = useIntlayer("dashboard-ledger");
    const close = () => setOpenMobile(false);
    return (
        <SidebarMenuItem>
            <SidebarMenuButton
                isActive={active}
                onClick={close}
                render={<Link to="/transactions" />}
                tooltip={nav.transactions.value}
            >
                <HugeiconsIcon
                    icon={active ? TransactionsActiveIcon : TransactionsIcon}
                    size={20}
                    strokeWidth={active ? ACTIVE_ICON_STROKE : 1.6}
                />
                <span>{nav.transactions.value}</span>
            </SidebarMenuButton>
            {toReview ? (
                <SidebarMenuBadge
                    className="group-data-[collapsible=icon]:text-app-micro pointer-events-auto p-0 group-data-[collapsible=icon]:top-0 group-data-[collapsible=icon]:right-0.5 group-data-[collapsible=icon]:flex group-data-[collapsible=icon]:h-auto group-data-[collapsible=icon]:min-w-0 group-data-[collapsible=icon]:bg-transparent group-data-[collapsible=icon]:p-0"
                    key={toReview}
                >
                    <Link
                        aria-label={`${review.dot.value} · ${toReview}`}
                        className="rounded-app-xs hover:bg-sidebar-accent flex h-5 min-w-5 items-center justify-center px-1 group-data-[collapsible=icon]:h-auto group-data-[collapsible=icon]:min-w-0 group-data-[collapsible=icon]:px-0"
                        onClick={close}
                        search={{ span: "all", type: "review" }}
                        to="/transactions"
                    >
                        {toReview}
                    </Link>
                </SidebarMenuBadge>
            ) : null}
        </SidebarMenuItem>
    );
}

function Search({ onOpen }: { onOpen: () => void }) {
    const { nav } = useIntlayer("dashboard");
    return (
        <SidebarMenu className="px-3 pb-2">
            <SidebarMenuItem>
                <SidebarMenuButton
                    className="app-search text-sidebar-foreground/65 hover:text-sidebar-foreground h-9 px-2.5"
                    onClick={() => {
                        onOpen();
                        setPaletteOpen(true);
                    }}
                    variant="outline"
                >
                    <HugeiconsIcon icon={Search01Icon} size={16} strokeWidth={1.6} />
                    <span className="flex-1">{nav.search.value}</span>
                    <Kbd className="border-sidebar-border text-sidebar-foreground/60 bg-transparent pointer-coarse:hidden">
                        ⌘K
                    </Kbd>
                </SidebarMenuButton>
            </SidebarMenuItem>
        </SidebarMenu>
    );
}

function Brand({ onNavigate }: { onNavigate: () => void }) {
    const { nav } = useIntlayer("dashboard");
    return (
        <Link
            aria-label={nav.home.value}
            className="focus-visible:ring-sidebar-ring rounded-app-sm flex h-9 min-w-0 flex-1 items-center gap-2.5 px-1 outline-none focus-visible:ring-2 focus-visible:ring-inset"
            onClick={onNavigate}
            to="/"
        >
            <LogoMark className="text-app-tint size-7 shrink-0" />
            <span className="text-app-brand text-sidebar-foreground truncate font-semibold">Outlayr</span>
        </Link>
    );
}

function NavGroup({ children, label, separator = true }: { children: ReactNode; label: string; separator?: boolean }) {
    const [open, setOpen] = useState(true);
    const { isMobile, state } = useSidebar();
    const iconOnly = state === "collapsed" && !isMobile;
    return (
        <Collapsible
            className="group/collapsible"
            onOpenChange={(next, details) => {
                if (iconOnly) {
                    details.cancel();
                } else {
                    setOpen(next);
                }
            }}
            open={iconOnly ? true : open}
        >
            <SidebarGroup className="px-4 py-1">
                <SidebarGroupLabel
                    className="group/label text-sidebar-foreground/60 ring-sidebar-ring hover:text-sidebar-foreground h-8 cursor-pointer px-2 transition-colors group-data-[collapsible=icon]:pointer-events-none"
                    render={<CollapsibleTrigger inert={iconOnly} type="button" />}
                >
                    <span>{label}</span>
                    <HugeiconsIcon
                        className="ms-auto -rotate-90 transition-transform group-data-open/label:rotate-0"
                        icon={ArrowDown01Icon}
                        size={14}
                        strokeWidth={1.6}
                    />
                </SidebarGroupLabel>
                <CollapsibleContent>
                    <SidebarGroupContent>
                        <SidebarMenu>{children}</SidebarMenu>
                    </SidebarGroupContent>
                </CollapsibleContent>
            </SidebarGroup>
            {separator ? (
                <span aria-hidden data-fold-rule="" className="hidden">
                    <SidebarSeparator className="mx-4 my-1.5" />
                </span>
            ) : null}
        </Collapsible>
    );
}

export function Sidebar() {
    const { account, nav } = useIntlayer("dashboard");
    const { overview } = useIntlayer("dashboard-shell");
    const { state, isMobile, openMobile, setOpenMobile } = useSidebar();
    const collapsed = state === "collapsed" && !isMobile;
    const tabbed = usePhoneTabs();
    const router = useRouter();
    useWhen(openMobile, () => router.subscribe("onBeforeNavigate", () => setOpenMobile(false)));
    const { feed } = useNotices();
    const due = feed ? feed.notices.filter((notice) => notice.kind === "recurring").length : 0;
    const close = () => setOpenMobile(false);
    return (
        <NavSidebar aria-label={nav.label.value} className="app-shell app-nav ph-no-capture">
            <SidebarHeader className="flex-row items-center gap-2 px-4 py-3 pb-1">
                <Brand onNavigate={close} />
                <SidebarTrigger
                    inert={collapsed}
                    className="text-sidebar-foreground/60 hover:bg-sidebar-accent hover:text-sidebar-foreground shrink-0"
                    label={isMobile ? nav.close.value : nav.collapse.value}
                >
                    {isMobile ? <HugeiconsIcon icon={Cancel01Icon} size={18} strokeWidth={1.6} /> : undefined}
                </SidebarTrigger>
            </SidebarHeader>
            {isMobile ? (
                <>
                    <SidebarMenu className="px-4 pt-1 pb-2">
                        <SidebarMenuItem>
                            <ProfileSwitcher
                                render={
                                    <SidebarMenuButton className="data-popup-open:bg-sidebar-accent data-popup-open:text-sidebar-accent-foreground gap-2 px-2" />
                                }
                            />
                        </SidebarMenuItem>
                    </SidebarMenu>
                    <Search onOpen={close} />
                </>
            ) : null}
            <SidebarContent className={cn("relative pb-2", isMobile ? "pt-1" : "pt-2")}>
                {isMobile ? null : <SidebarHighlight />}
                {tabbed ? null : (
                    <>
                        <div data-rail-accounts="" inert={collapsed}>
                            <div className="overflow-hidden">
                                <SidebarAccounts />
                                <SidebarSeparator className="mx-3 my-1" />
                            </div>
                        </div>
                        <NavGroup label={overview.value}>
                            <Destination
                                activeIcon={DashboardActiveIcon}
                                icon={DashboardIcon}
                                label={nav.dashboard.value}
                                to="/"
                            />
                            <TransactionsDestination />
                            <Destination
                                activeIcon={AccountsActiveIcon}
                                icon={AccountsIcon}
                                label={nav.accounts.value}
                                to="/accounts"
                            />
                            <Destination
                                activeIcon={InsightsActiveIcon}
                                icon={InsightsIcon}
                                label={nav.insights.value}
                                to="/insights"
                            />
                        </NavGroup>
                    </>
                )}
                <NavGroup label={nav.plan.value}>
                    <Destination
                        activeIcon={BudgetsActiveIcon}
                        icon={BudgetsIcon}
                        label={nav.budgets.value}
                        to="/budgets"
                    />
                    <Destination activeIcon={GoalsActiveIcon} icon={GoalsIcon} label={nav.goals.value} to="/goals" />
                    <Destination
                        badge={due > 0 ? nav.due({ count: String(due) }).value : null}
                        activeIcon={RecurringActiveIcon}
                        icon={RecurringIcon}
                        label={nav.recurring.value}
                        to="/recurring"
                    />
                    <Destination activeIcon={DebtsActiveIcon} icon={DebtsIcon} label={nav.debts.value} to="/debts" />
                    <Destination
                        activeIcon={InstallmentsActiveIcon}
                        icon={InstallmentsIcon}
                        label={nav.installments.value}
                        to="/installments"
                    />
                </NavGroup>
                <NavGroup label={nav.tools.value} separator={false}>
                    <Destination
                        activeIcon={ImportActiveIcon}
                        icon={ImportIcon}
                        label={nav.import.value}
                        to="/import"
                    />
                    <Destination activeIcon={RulesActiveIcon} icon={RulesIcon} label={nav.rules.value} to="/rules" />
                    {isMobile ? (
                        <Destination
                            activeIcon={SettingsActiveIcon}
                            icon={SettingsIcon}
                            label={account.settings.value}
                            to="/settings"
                        />
                    ) : null}
                </NavGroup>
            </SidebarContent>
            <SidebarFooter className="border-sidebar-border border-t p-2">
                <UserMenu />
            </SidebarFooter>
        </NavSidebar>
    );
}
