import Analytics01Icon from "@hugeicons/core-free-icons/Analytics01Icon";
import BankIcon from "@hugeicons/core-free-icons/BankIcon";
import CalendarCheckIn01Icon from "@hugeicons/core-free-icons/CalendarCheckIn01Icon";
import DashboardSquare01Icon from "@hugeicons/core-free-icons/DashboardSquare01Icon";
import Flag02Icon from "@hugeicons/core-free-icons/Flag02Icon";
import HandCoinsIcon from "@hugeicons/core-free-icons/HandCoinsIcon";
import MagicWand01Icon from "@hugeicons/core-free-icons/MagicWand01Icon";
import PieChartIcon from "@hugeicons/core-free-icons/PieChartIcon";
import RepeatIcon from "@hugeicons/core-free-icons/RepeatIcon";
import Settings02Icon from "@hugeicons/core-free-icons/Settings02Icon";
import TransactionHistoryIcon from "@hugeicons/core-free-icons/TransactionHistoryIcon";
import Upload04Icon from "@hugeicons/core-free-icons/Upload04Icon";
import { HugeiconsIcon } from "@hugeicons/react";
import type { IconSvgElement } from "@hugeicons/react";
import { useOnMount } from "@outlayr/shared/lifecycle";
import { useLocation, useMatch } from "@tanstack/react-router";
import { useState } from "react";
import type { ReactNode } from "react";
import { useIntlayer } from "react-intlayer";

import { ProfileSwitcher } from "@/components/dashboard/profile/switcher";
import { Sidebar, useSidebar } from "@/components/ui/sidebar";
import { Tooltip } from "@/components/ui/tooltip";
import { accentCss } from "@/lib/accent";
import { useProfileMirror } from "@/lib/account-state";
import { LedgerSettingsContext, useLedgerSettings } from "@/lib/ledger-settings";
import { adoptLegacySidebarCollapsed, rememberSidebarCollapsed } from "@/lib/sidebar-state";

import { FlowRoot } from "../accounts/flows";
import { dockedNow, useDocked } from "../insights/use-wide";
import { NotificationsBell } from "./account-menu";
import { MobileBar, useSectionTitle } from "./mobile-bar";
import { ShellReady } from "./shell-ready";
import { Sidebar as DashboardSidebar } from "./sidebar";
import { StatusBars } from "./status-bars";

const SCROLL_KEYS = new Set(["ArrowDown", "ArrowUp", "End", "Home", "PageDown", "PageUp", " "]);

function forwardScrollKeys(content: HTMLDivElement | null) {
    const forward = (event: KeyboardEvent) => {
        if (!event.defaultPrevented && SCROLL_KEYS.has(event.key) && document.activeElement?.matches("body, nav a")) {
            content?.focus({ preventScroll: true });
        }
    };
    document.addEventListener("keydown", forward);
    return () => document.removeEventListener("keydown", forward);
}

const SECTION_ICONS = new Map<string, IconSvgElement>([
    ["accounts", BankIcon],
    ["budgets", PieChartIcon],
    ["debts", HandCoinsIcon],
    ["goals", Flag02Icon],
    ["import", Upload04Icon],
    ["insights", Analytics01Icon],
    ["installments", CalendarCheckIn01Icon],
    ["recurring", RepeatIcon],
    ["rules", MagicWand01Icon],
    ["settings", Settings02Icon],
    ["transactions", TransactionHistoryIcon],
]);

/** The desktop workspace bar: who the ledger belongs to, where they are, and what needs them. */
function WorkspaceBar() {
    const title = useSectionTitle();
    const section = useLocation({ select: (location) => location.pathname.split("/")[1] ?? "" });
    const Icon = SECTION_ICONS.get(section) ?? DashboardSquare01Icon;
    return (
        <header className="app-rise-in text-app-label text-muted-foreground flex h-15.5 shrink-0 items-center gap-2.75 ps-3.5 pe-6.5">
            <ProfileSwitcher />
            <span aria-hidden="true" className="bg-app-edge mx-1.5 h-4 w-px shrink-0" />
            <div className="text-app-ink flex min-w-0 items-center gap-2.5 font-[500]">
                <HugeiconsIcon className="shrink-0" icon={Icon} size={16} strokeWidth={1.6} />
                <span className="truncate">{title}</span>
            </div>
            <div className="ms-auto shrink-0">
                <NotificationsBell />
            </div>
        </header>
    );
}

/** `bare` drops the sidebar and the scroll pane: onboarding owns the whole window. */
export function DashboardShell({ bare = false, children }: { bare?: boolean; children: ReactNode }) {
    const settings = useLedgerSettings();
    const staticCharts = !settings.animatedCharts || undefined;
    const { skip } = useIntlayer("dashboard-shell");
    const roomy = useDocked();
    const [unfolded, setUnfolded] = useState(false);
    const savedCollapsed = useMatch({
        from: "/_account/_app",
        select: (match) => match.loaderData?.sidebarCollapsed,
        shouldThrow: false,
    });
    useProfileMirror();
    if (bare) {
        return (
            <Tooltip.Provider>
                <LedgerSettingsContext value={settings}>
                    <style>{accentCss(settings.accent)}</style>
                    <div className="app-shell ph-no-capture min-h-dvh text-sm" data-static-charts={staticCharts}>
                        <StatusBars placement="bare" />
                        <FlowRoot>{children}</FlowRoot>
                    </div>
                </LedgerSettingsContext>
            </Tooltip.Provider>
        );
    }
    return (
        <Tooltip.Provider>
            <LedgerSettingsContext value={settings}>
                <style>{accentCss(settings.accent)}</style>
                {/* Below 1280px the rail folds to icons so tables keep their columns.
                    Unfolding there lasts the visit and leaves the saved wide-screen choice alone. */}
                <Sidebar.Provider
                    className="app-shell ph-no-capture max-lg:bg-app-bg lg:bg-app-rail h-dvh min-h-0"
                    collapsed={roomy ? undefined : !unfolded}
                    data-static-charts={staticCharts}
                    defaultCollapsed={savedCollapsed ?? false}
                    mobileBreakpoint="64rem"
                    onCollapsedChange={(collapsed) => {
                        if (roomy) {
                            rememberSidebarCollapsed(collapsed);
                            return;
                        }
                        setUnfolded(!collapsed);
                    }}
                >
                    <a
                        className="bg-foreground text-background focus:rounded-app-lg fixed top-3 left-3 z-50 -translate-y-24 px-3 py-2 text-sm font-semibold focus:translate-y-0"
                        href="#main"
                    >
                        {skip}
                    </a>
                    <SidebarMemory saved={savedCollapsed ?? null} />
                    <FlowRoot>
                        <DashboardSidebar />
                        <div className="flex min-h-0 min-w-0 flex-1 flex-col lg:me-3 lg:mb-3">
                            <div className="hidden shrink-0 lg:block">
                                <WorkspaceBar />
                            </div>
                            <div
                                className="group/main bg-app-bg lg:rounded-app-2xl lg:border-app-rule min-h-0 flex-1 [scrollbar-gutter:stable] overflow-x-hidden overflow-y-auto overscroll-contain outline-none max-lg:rounded-none lg:border"
                                data-scroll-restoration-id="dashboard-content"
                                id="main"
                                ref={forwardScrollKeys}
                                tabIndex={-1}
                            >
                                <MobileBar />
                                <StatusBars placement="shell" />
                                <ShellReady value>{children}</ShellReady>
                            </div>
                        </div>
                    </FlowRoot>
                </Sidebar.Provider>
            </LedgerSettingsContext>
        </Tooltip.Provider>
    );
}

/** Adopts the fold a visitor saved before the cookie existed, once. */
function SidebarMemory({ saved }: { saved: boolean | null }) {
    const { collapsed, setCollapsed } = useSidebar();
    useOnMount(() => {
        if (saved !== null) {
            return;
        }
        const legacy = adoptLegacySidebarCollapsed();
        // Below 1280px the shell owns the fold; the saved value is only the wide-screen choice.
        if (legacy !== null && legacy !== collapsed && dockedNow()) {
            setCollapsed(legacy);
        }
    });
    return null;
}
