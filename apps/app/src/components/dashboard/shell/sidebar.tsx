import Analytics01Icon from "@hugeicons/core-free-icons/Analytics01Icon";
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
import { useIntlayer } from "react-intlayer";

import { ProfileSwitcher } from "@/components/dashboard/profile/switcher";
import { LogoMark } from "@/components/logo-mark";
import { Sidebar as NavSidebar, useSidebar } from "@/components/ui/sidebar";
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

const BADGE =
    "app-badge h-5 min-w-5 rounded-app-xs! bg-app-fill font-app-mono text-app-micro text-muted-foreground group-data-[active]/item:bg-app-selected group-data-[active]/item:text-app-tint";

const GROUP_RULE = "mt-3.5 border-t border-app-rule pt-2.25";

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
    return (
        <NavSidebar.Item
            active={active}
            href={to}
            icon={<HugeiconsIcon icon={icon} size={18} strokeWidth={1.6} />}
            label={label}
            render={<Link to={to} />}
        >
            {label}
            {/* Keyed by its text so a new count replays the tick. */}
            {badge ? (
                <NavSidebar.Badge className={BADGE} key={badge}>
                    {badge}
                </NavSidebar.Badge>
            ) : null}
        </NavSidebar.Item>
    );
}

function Search({ mobile, onOpen }: { mobile: boolean; onOpen: () => void }) {
    const { nav } = useIntlayer("dashboard");
    return (
        <NavSidebar.Item
            className={cn(
                "app-search border-app-edge text-app-label text-muted-foreground hover:border-app-strong hover:text-app-ink border px-2.75 data-[icons-only]:border-0 data-[icons-only]:px-0 [&_[data-slot=sidebar-label]]:flex [&_[data-slot=sidebar-label]]:items-center",
                mobile && "mb-2"
            )}
            icon={<HugeiconsIcon icon={Search01Icon} size={16} strokeWidth={1.6} />}
            label={nav.search.value}
            onClick={() => {
                onOpen();
                setPaletteOpen(true);
            }}
        >
            {nav.search}
            <kbd className="text-muted-foreground font-app-mono text-app-micro ms-auto pointer-coarse:hidden">⌘K</kbd>
        </NavSidebar.Item>
    );
}

function Fold() {
    const { nav } = useIntlayer("dashboard");
    const { mobile } = useSidebar();
    return (
        <NavSidebar.Trigger
            collapseLabel={mobile ? nav.close.value : nav.collapse.value}
            expandLabel={nav.collapse.value}
        >
            {mobile ? <HugeiconsIcon icon={Cancel01Icon} size={18} strokeWidth={1.6} /> : undefined}
        </NavSidebar.Trigger>
    );
}

function Brand({ collapsed }: { collapsed: boolean }) {
    const { nav } = useIntlayer("dashboard");
    return (
        <Link
            aria-label={nav.home.value}
            className={cn(
                "rounded-app-sm focus-visible:ring-ring flex min-w-0 items-center gap-2.5 outline-none focus-visible:ring-2 focus-visible:ring-inset",
                collapsed ? "size-8 flex-none justify-center" : "h-9 flex-1 px-1"
            )}
            to="/"
        >
            <LogoMark className="text-app-tint size-7 shrink-0" />
            {collapsed ? null : <span className="text-app-brand truncate font-semibold">Outlayr</span>}
        </Link>
    );
}

export function Sidebar() {
    const { nav } = useIntlayer("dashboard");
    const { collapsed: folded, mobile, mobileOpen, setMobileOpen } = useSidebar();
    const collapsed = folded && !mobile;
    const router = useRouter();
    useWhen(mobileOpen, () => router.subscribe("onBeforeNavigate", () => setMobileOpen(false)));
    const toReview = useReviewCount();
    const { review } = useIntlayer("dashboard-ledger");
    const { feed } = useNotices();
    const due = feed ? feed.notices.filter((notice) => notice.kind === "recurring").length : 0;
    const close = () => setMobileOpen(false);
    return (
        // Only the expanded rail is a size container: collapsed, its tooltips are position fixed,
        // and containment would trap them.
        <NavSidebar
            aria-label={nav.label.value}
            className="app-shell app-nav ph-no-capture not-data-collapsed:[container-type:size] max-lg:not-data-mobile:hidden"
            expandedWidth="var(--spacing-app-sidebar)"
        >
            <NavSidebar.Header>
                <Brand collapsed={collapsed} />
                <Fold />
            </NavSidebar.Header>
            {mobile ? (
                <div className="pb-2">
                    <ProfileSwitcher className="w-full" />
                </div>
            ) : null}
            <NavSidebar.Content className={mobile ? "gap-1 pt-1" : "pt-2.25"}>
                <Search mobile={mobile} onOpen={close} />
                <NavSidebar.Group
                    className={mobile ? undefined : "mt-4"}
                    label={mobile || collapsed ? undefined : nav.label.value}
                >
                    <Destination icon={DashboardSquare01Icon} label={nav.dashboard.value} to="/" />
                    <div className="relative">
                        <Destination icon={TransactionHistoryIcon} label={nav.transactions.value} to="/transactions" />
                        {toReview && !collapsed ? (
                            <Link
                                aria-label={`${review.dot.value} · ${toReview}`}
                                className="rounded-app-sm hover:bg-app-fill absolute end-2 top-1/2 flex min-h-7 min-w-7 -translate-y-1/2 items-center justify-center"
                                onClick={close}
                                search={{ span: "all", type: "review" }}
                                to="/transactions"
                            >
                                <span className={`${BADGE} flex items-center justify-center px-1`} key={toReview}>
                                    {toReview}
                                </span>
                            </Link>
                        ) : null}
                    </div>
                    <Destination icon={BankIcon} label={nav.accounts.value} to="/accounts" />
                    <Destination icon={Analytics01Icon} label={nav.insights.value} to="/insights" />
                </NavSidebar.Group>
                <NavSidebar.Group
                    className={mobile ? undefined : GROUP_RULE}
                    label={mobile || collapsed ? undefined : nav.plan.value}
                >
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
                </NavSidebar.Group>
                <NavSidebar.Group
                    className={mobile ? undefined : GROUP_RULE}
                    label={mobile || collapsed ? undefined : nav.tools.value}
                >
                    <Destination icon={Upload04Icon} label={nav.import.value} to="/import" />
                    <Destination icon={MagicWand01Icon} label={nav.rules.value} to="/rules" />
                </NavSidebar.Group>
            </NavSidebar.Content>
            <NavSidebar.Footer>
                {mobile ? null : <SidebarAccounts />}
                <UserMenu collapsed={collapsed} />
            </NavSidebar.Footer>
            <NavSidebar.Rail label={nav.collapse.value} />
        </NavSidebar>
    );
}
