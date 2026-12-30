import Analytics01Icon from "@hugeicons/core-free-icons/Analytics01Icon";
import BankIcon from "@hugeicons/core-free-icons/BankIcon";
import CalendarCheckIn01Icon from "@hugeicons/core-free-icons/CalendarCheckIn01Icon";
import DashboardSquare01Icon from "@hugeicons/core-free-icons/DashboardSquare01Icon";
import Flag02Icon from "@hugeicons/core-free-icons/Flag02Icon";
import HandCoinsIcon from "@hugeicons/core-free-icons/HandCoinsIcon";
import MagicWand01Icon from "@hugeicons/core-free-icons/MagicWand01Icon";
import PieChartIcon from "@hugeicons/core-free-icons/PieChartIcon";
import RepeatIcon from "@hugeicons/core-free-icons/RepeatIcon";
import Search01Icon from "@hugeicons/core-free-icons/Search01Icon";
import Settings02Icon from "@hugeicons/core-free-icons/Settings02Icon";
import TransactionHistoryIcon from "@hugeicons/core-free-icons/TransactionHistoryIcon";
import Upload04Icon from "@hugeicons/core-free-icons/Upload04Icon";
import { HugeiconsIcon } from "@hugeicons/react";
import type { IconSvgElement } from "@hugeicons/react";
import { useOnMount } from "@outlayr/shared/lifecycle";
import { useLocation, useMatch } from "@tanstack/react-router";
import { Suspense, useState } from "react";
import type { ReactNode } from "react";
import { useIntlayer } from "react-intlayer";

import { ProfileSwitcher } from "@/components/dashboard/profile/switcher";
import { Button } from "@/components/ui/button";
import { Kbd } from "@/components/ui/kbd";
import { SidebarInset, SidebarProvider, SidebarTrigger, useSidebar } from "@/components/ui/sidebar";
import { TooltipProvider } from "@/components/ui/tooltip";
import { accentCss } from "@/lib/accent";
import { useProfileMirror } from "@/lib/account-state";
import { LedgerSettingsContext, useLedgerSettings } from "@/lib/ledger-settings";
import { adoptLegacySidebarCollapsed, rememberSidebarCollapsed } from "@/lib/sidebar-state";

import { FlowRoot } from "../accounts/flows";
import { useDocked } from "../insights/use-wide";
import { NotificationsBell } from "./account-menu";
import { MobileBar } from "./mobile-bar";
import { setPaletteOpen } from "./palette-open";
import { PhoneTabs } from "./phone-tabs";
import { sectionOf } from "./section";
import type { Section } from "./section";
import { useSectionTitle } from "./section-title";
import { ShellReady } from "./shell-ready";
import { Sidebar as DashboardSidebar } from "./sidebar";
import { StatusBars } from "./status-bars";

const SCROLL_KEYS = new Set(["ArrowDown", "ArrowUp", "End", "Home", "PageDown", "PageUp", " "]);

function forwardScrollKeys(content: HTMLDivElement | null) {
    const forward = (event: KeyboardEvent) => {
        if (
            !event.defaultPrevented &&
            SCROLL_KEYS.has(event.key) &&
            document.activeElement?.matches("body, [data-desktop-sidebar] a")
        ) {
            content?.focus({ preventScroll: true });
        }
    };
    document.addEventListener("keydown", forward);
    return () => document.removeEventListener("keydown", forward);
}

const SECTION_ICONS: Record<Section, IconSvgElement> = {
    accounts: BankIcon,
    budgets: PieChartIcon,
    debts: HandCoinsIcon,
    goals: Flag02Icon,
    import: Upload04Icon,
    insights: Analytics01Icon,
    installments: CalendarCheckIn01Icon,
    recurring: RepeatIcon,
    rules: MagicWand01Icon,
    settings: Settings02Icon,
    transactions: TransactionHistoryIcon,
};

/** The desktop workspace bar: the section, search, the profile in view and what needs them. */
function WorkspaceBar() {
    const section = useLocation({ select: (location) => sectionOf(location.pathname) });
    const title = useSectionTitle(section);
    const Icon = section === null ? DashboardSquare01Icon : SECTION_ICONS[section];
    const { nav } = useIntlayer("dashboard");
    const { isMobile, state } = useSidebar();
    return (
        <header
            className="border-app-rule text-app-label text-muted-foreground relative grid h-16 shrink-0 grid-cols-[minmax(0,1fr)_minmax(0,21.5rem)_minmax(0,1fr)] items-center gap-3 border-b px-4 lg:px-6"
            data-slot="workspace-bar"
        >
            <div className="flex min-w-0 items-center gap-2.5">
                <div data-expand-sidebar="" data-fold={state} inert={state !== "collapsed" || isMobile}>
                    <SidebarTrigger
                        className="text-muted-foreground hover:text-app-ink -ms-2"
                        label={nav.collapse.value}
                    />
                </div>
                <div className="text-app-ink flex min-w-0 items-center gap-2.5 font-medium">
                    <HugeiconsIcon className="shrink-0" icon={Icon} size={18} strokeWidth={1.6} />
                    <span className="truncate">{title}</span>
                </div>
            </div>
            <Button
                className="text-muted-foreground hover:text-app-ink w-full min-w-0 justify-start gap-2 font-normal"
                onClick={() => setPaletteOpen(true)}
                variant="outline"
            >
                <HugeiconsIcon className="shrink-0" icon={Search01Icon} size={16} strokeWidth={1.6} />
                <span className="flex-1 truncate text-left">{nav.search.value}</span>
                <Kbd className="text-muted-foreground border-0 bg-transparent px-0 pointer-coarse:hidden">⌘K</Kbd>
            </Button>
            <div className="flex min-w-0 items-center justify-end gap-2">
                <ProfileSwitcher />
                <span aria-hidden="true" className="bg-app-edge mx-1 h-4 w-px shrink-0" />
                <NotificationsBell />
            </div>
        </header>
    );
}

// A sheet of its own reaches charts in portaled sheets too. The body:has() rule it replaces made Chrome restyle the
// whole page on every DOM change, about 20ms a frame while a toast types its title.
const STATIC_CHARTS = `:root :is(${[
    ".app-home-figure-in",
    ".app-home-chart-in",
    ".app-home-row-in",
    '.app-home-meter [data-slot="progress-indicator"]',
    ".app-chart-in",
    ".app-column-grow",
    ".app-bar-scale-in",
    ".app-bar-grow-in",
    ".app-segment-in",
    ".app-days-in > button",
    ".app-days-in > span > span",
    ".app-goal-chart .recharts-line-curve",
    "[data-flow-net]",
    '[data-flow-waterfall="bar"]',
    "[data-rank-line]",
    '[data-recap="bar"]',
    '[data-report="bar"]',
    '[data-year="dot"]',
    '[data-year="line"]',
].join(",")}){animation:none}:root [data-rank-move]{transition:none}`;

/** `bare` drops the sidebar and the scroll pane: onboarding owns the whole window. */
export function DashboardShell({ bare = false, children }: { bare?: boolean; children: ReactNode }) {
    const settings = useLedgerSettings();
    const { skip } = useIntlayer("dashboard-shell");
    const roomy = useDocked();
    const [unfolded, setUnfolded] = useState(false);
    const savedCollapsed = useMatch({
        from: "/_account/_app",
        select: (match) => match.loaderData?.sidebarCollapsed,
        shouldThrow: false,
    });
    const [collapsed, setCollapsed] = useState(savedCollapsed ?? false);
    useProfileMirror();
    if (bare) {
        return (
            <TooltipProvider>
                <LedgerSettingsContext value={settings}>
                    <style>{accentCss(settings.accent)}</style>
                    {settings.animatedCharts ? null : <style>{STATIC_CHARTS}</style>}
                    <div className="app-shell ph-no-capture min-h-dvh text-sm">
                        <StatusBars placement="bare" />
                        <FlowRoot>{children}</FlowRoot>
                    </div>
                </LedgerSettingsContext>
            </TooltipProvider>
        );
    }
    return (
        <TooltipProvider>
            <LedgerSettingsContext value={settings}>
                <style>{accentCss(settings.accent)}</style>
                {settings.animatedCharts ? null : <style>{STATIC_CHARTS}</style>}
                {/* Below 1280px the rail folds to icons so tables keep their columns.
                    Unfolding there lasts the visit and leaves the saved wide-screen choice alone. */}
                <SidebarProvider
                    className="app-shell ph-no-capture bg-app-page h-dvh min-h-0"
                    onOpenChange={(next) => {
                        if (roomy) {
                            setCollapsed(!next);
                            rememberSidebarCollapsed(!next);
                            return;
                        }
                        setUnfolded(next);
                    }}
                    open={roomy ? !collapsed : unfolded}
                >
                    <a
                        className="bg-foreground text-background focus:rounded-app-lg fixed top-3 left-3 z-50 -translate-y-24 px-3 py-2 text-sm font-semibold focus:translate-y-0"
                        href="#main"
                    >
                        {skip}
                    </a>
                    <SidebarMemory saved={savedCollapsed ?? null} setCollapsed={setCollapsed} />
                    <FlowRoot>
                        <DashboardSidebar />
                        <SidebarInset className="bg-app-page flex min-h-0 min-w-0 flex-1 flex-col">
                            <div className="hidden shrink-0 lg:block">
                                <WorkspaceBar />
                            </div>
                            <div
                                className="group/main relative min-h-0 flex-1 [scrollbar-gutter:stable] overflow-x-hidden overflow-y-auto overscroll-contain outline-none"
                                data-scroll-restoration-id="dashboard-content"
                                id="main"
                                ref={forwardScrollKeys}
                                tabIndex={-1}
                            >
                                <MobileBar />
                                <StatusBars placement="shell" />
                                <ShellReady value>
                                    {/* A page and its skeleton read the same lazy text, so a first visit suspends both.
                                        Without this boundary the sidebar and the tab bar vanish with them. */}
                                    <Suspense fallback={null}>{children}</Suspense>
                                </ShellReady>
                            </div>
                            <PhoneTabs />
                        </SidebarInset>
                    </FlowRoot>
                </SidebarProvider>
            </LedgerSettingsContext>
        </TooltipProvider>
    );
}

/** Adopts the fold a visitor saved before the cookie existed, once. */
function SidebarMemory({ saved, setCollapsed }: { saved: boolean | null; setCollapsed: (collapsed: boolean) => void }) {
    useOnMount(() => {
        if (saved !== null) {
            return;
        }
        const legacy = adoptLegacySidebarCollapsed();
        if (legacy !== null) {
            setCollapsed(legacy);
        }
    });
    return null;
}
