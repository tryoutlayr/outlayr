import Analytics01Icon from "@hugeicons/core-free-icons/Analytics01Icon";
import ArrowDown01Icon from "@hugeicons/core-free-icons/ArrowDown01Icon";
import BankIcon from "@hugeicons/core-free-icons/BankIcon";
import CalendarCheckIn01Icon from "@hugeicons/core-free-icons/CalendarCheckIn01Icon";
import Cancel01Icon from "@hugeicons/core-free-icons/Cancel01Icon";
import DashboardSquare01Icon from "@hugeicons/core-free-icons/DashboardSquare01Icon";
import Flag02Icon from "@hugeicons/core-free-icons/Flag02Icon";
import HandCoinsIcon from "@hugeicons/core-free-icons/HandCoinsIcon";
import MagicWand01Icon from "@hugeicons/core-free-icons/MagicWand01Icon";
import PieChartIcon from "@hugeicons/core-free-icons/PieChartIcon";
import RepeatIcon from "@hugeicons/core-free-icons/RepeatIcon";
import Search01Icon from "@hugeicons/core-free-icons/Search01Icon";
import TransactionHistoryIcon from "@hugeicons/core-free-icons/TransactionHistoryIcon";
import Upload04Icon from "@hugeicons/core-free-icons/Upload04Icon";
import { HugeiconsIcon } from "@hugeicons/react";
import type { IconSvgElement } from "@hugeicons/react";
import { useWhen } from "@outlayr/shared/lifecycle";
import { Link, useLocation, useRouter } from "@tanstack/react-router";
import { useState } from "react";
import type { ReactNode } from "react";
import { useIntlayer } from "react-intlayer";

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
import { useReviewCount } from "./review-count";
import { SidebarAccounts } from "./sidebar-accounts";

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
    | "/transactions";

function Destination({
    badge = null,
    icon,
    label,
    to,
}: {
    badge?: string | null;
    icon: IconSvgElement;
    label: string;
    to: Path;
}) {
    const active = useLocation({
        select: ({ pathname }) => (to === "/" ? pathname === "/" : pathname === to || pathname.startsWith(`${to}/`)),
    });
    const { isMobile, setOpenMobile, state } = useSidebar();
    const showTooltip = state === "collapsed" && !isMobile;
    return (
        <SidebarMenuItem>
            <SidebarMenuButton
                isActive={active}
                onClick={() => setOpenMobile(false)}
                render={<Link to={to} />}
                tooltip={showTooltip ? label : undefined}
            >
                <HugeiconsIcon icon={icon} size={18} strokeWidth={1.6} />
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
    const { isMobile, setOpenMobile, state } = useSidebar();
    const showTooltip = state === "collapsed" && !isMobile;
    const toReview = useReviewCount();
    const { review } = useIntlayer("dashboard-ledger");
    const close = () => setOpenMobile(false);
    return (
        <SidebarMenuItem>
            <SidebarMenuButton
                isActive={active}
                onClick={close}
                render={<Link to="/transactions" />}
                tooltip={showTooltip ? nav.transactions.value : undefined}
            >
                <HugeiconsIcon icon={TransactionHistoryIcon} size={18} strokeWidth={1.6} />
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

function Brand({ collapsed, onNavigate }: { collapsed: boolean; onNavigate: () => void }) {
    const { nav } = useIntlayer("dashboard");
    return (
        <Link
            aria-label={nav.home.value}
            className={cn(
                "focus-visible:ring-sidebar-ring rounded-app-sm flex min-w-0 items-center gap-2.5 outline-none focus-visible:ring-2 focus-visible:ring-inset",
                collapsed ? "size-7 flex-none justify-center self-center" : "h-9 flex-1 px-1"
            )}
            onClick={onNavigate}
            to="/"
        >
            <LogoMark className="text-app-tint size-7 shrink-0" />
            {collapsed ? null : (
                <span className="text-app-brand text-sidebar-foreground truncate font-semibold">Outlayr</span>
            )}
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
            onOpenChange={(next) => {
                if (!iconOnly) {
                    setOpen(next);
                }
            }}
            open={iconOnly ? true : open}
        >
            <SidebarGroup className="px-4 py-1 group-data-[collapsible=icon]:p-2">
                <SidebarGroupLabel
                    className="group/label text-sidebar-foreground/60 ring-sidebar-ring hover:text-sidebar-foreground h-8 cursor-pointer px-2 transition-colors group-data-[collapsible=icon]:pointer-events-none"
                    render={<CollapsibleTrigger tabIndex={iconOnly ? -1 : undefined} type="button" />}
                >
                    <span>{label}</span>
                    <HugeiconsIcon
                        className="ms-auto -rotate-90 transition-transform group-data-[panel-open]/label:rotate-0"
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
                <span aria-hidden className="hidden group-data-[collapsible=icon]:block">
                    <SidebarSeparator className="mx-4 my-1.5" />
                </span>
            ) : null}
        </Collapsible>
    );
}

export function Sidebar() {
    const { nav } = useIntlayer("dashboard");
    const { overview } = useIntlayer("dashboard-shell");
    const { state, isMobile, openMobile, setOpenMobile } = useSidebar();
    const collapsed = state === "collapsed" && !isMobile;
    const router = useRouter();
    useWhen(openMobile, () => router.subscribe("onBeforeNavigate", () => setOpenMobile(false)));
    const { feed } = useNotices();
    const due = feed ? feed.notices.filter((notice) => notice.kind === "recurring").length : 0;
    const close = () => setOpenMobile(false);
    return (
        <NavSidebar aria-label={nav.label.value} className="app-shell app-nav ph-no-capture">
            <SidebarHeader className="flex-row items-center gap-2 px-4 py-3 pb-1 group-data-[collapsible=icon]:px-3 group-data-[collapsible=icon]:py-2.5">
                <Brand collapsed={collapsed} onNavigate={close} />
                {collapsed ? null : (
                    <SidebarTrigger
                        className="text-sidebar-foreground/60 hover:bg-sidebar-accent hover:text-sidebar-foreground shrink-0"
                        label={isMobile ? nav.close.value : nav.collapse.value}
                    >
                        {isMobile ? <HugeiconsIcon icon={Cancel01Icon} size={18} strokeWidth={1.6} /> : undefined}
                    </SidebarTrigger>
                )}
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
            <SidebarContent className={cn("pb-2", isMobile ? "pt-1" : "pt-2")}>
                <SidebarAccounts />
                <SidebarSeparator className="mx-3 my-1" />
                <NavGroup label={overview.value}>
                    <Destination icon={DashboardSquare01Icon} label={nav.dashboard.value} to="/" />
                    <TransactionsDestination />
                    <Destination icon={BankIcon} label={nav.accounts.value} to="/accounts" />
                    <Destination icon={Analytics01Icon} label={nav.insights.value} to="/insights" />
                </NavGroup>
                <NavGroup label={nav.plan.value}>
                    <Destination icon={PieChartIcon} label={nav.budgets.value} to="/budgets" />
                    <Destination icon={Flag02Icon} label={nav.goals.value} to="/goals" />
                    <Destination
                        badge={due > 0 ? nav.due({ count: String(due) }).value : null}
                        icon={RepeatIcon}
                        label={nav.recurring.value}
                        to="/recurring"
                    />
                    <Destination icon={HandCoinsIcon} label={nav.debts.value} to="/debts" />
                    <Destination icon={CalendarCheckIn01Icon} label={nav.installments.value} to="/installments" />
                </NavGroup>
                <NavGroup label={nav.tools.value} separator={false}>
                    <Destination icon={Upload04Icon} label={nav.import.value} to="/import" />
                    <Destination icon={MagicWand01Icon} label={nav.rules.value} to="/rules" />
                </NavGroup>
            </SidebarContent>
            <SidebarFooter className="border-sidebar-border border-t p-2 group-data-[collapsible=icon]:border-t-0">
                <UserMenu />
            </SidebarFooter>
        </NavSidebar>
    );
}
