import { useOnMount } from "@outlayr/shared/lifecycle";
import { Suspense } from "react";
import type { ReactNode } from "react";
import { useIntlayer } from "react-intlayer";

import { SidebarInset, SidebarProvider, useSidebar } from "@/components/ui/sidebar";
import { accentCss } from "@/lib/accent";
import { useProfileMirror } from "@/lib/account-state";
import { LedgerSettingsContext, useLedgerSettings } from "@/lib/ledger-settings";
import { forgetSidebarFold } from "@/lib/sidebar-state";

import { FlowRoot } from "../accounts/flows";
import { Balances } from "./balances";
import { MobileBar } from "./mobile-bar";
import { NavigationBar } from "./navigation-bar";
import { PhoneTabs } from "./phone-tabs";
import { ShellReady } from "./shell-ready";
import { Sidebar as DashboardSidebar } from "./sidebar";
import { StatusBars } from "./status-bars";

const SCROLL_KEYS = new Set(["ArrowDown", "ArrowUp", "End", "Home", "PageDown", "PageUp", " "]);

function forwardScrollKeys(content: HTMLDivElement | null) {
    const forward = (event: KeyboardEvent) => {
        if (
            !event.defaultPrevented &&
            SCROLL_KEYS.has(event.key) &&
            document.activeElement?.matches("body, [data-app-bar] a:not([data-nav-panel] a)")
        ) {
            content?.focus({ preventScroll: true });
        }
    };
    document.addEventListener("keydown", forward);
    return () => document.removeEventListener("keydown", forward);
}

// A sheet of its own reaches charts in portaled sheets too. The body:has() rule it replaces made Chrome restyle the
// whole page on every DOM change, about 20ms a frame while a toast types its title.
const STATIC_CHARTS = `:root :is(${[
    ".app-home-figure-in",
    ".app-home-chart-in",
    ".app-home-row-in",
    '.app-home-meter [data-slot="progress-indicator"]',
    ".app-meter-in",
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

/** The full list of places, which a phone opens from More. A desktop has them in the bar. */
function PhoneDrawer() {
    const { isMobile } = useSidebar();
    return isMobile ? <DashboardSidebar /> : null;
}

/** `bare` drops the navigation and the scroll pane: onboarding owns the whole window. */
export function DashboardShell({ bare = false, children }: { bare?: boolean; children: ReactNode }) {
    const settings = useLedgerSettings();
    const { skip } = useIntlayer("dashboard-shell");
    useProfileMirror();
    useOnMount(() => {
        forgetSidebarFold();
    });
    if (bare) {
        return (
            <LedgerSettingsContext value={settings}>
                <style>{accentCss(settings.accent)}</style>
                {settings.animatedCharts ? null : <style>{STATIC_CHARTS}</style>}
                <div className="app-shell ph-no-capture min-h-dvh text-sm">
                    <StatusBars placement="bare" />
                    <FlowRoot>{children}</FlowRoot>
                </div>
            </LedgerSettingsContext>
        );
    }
    return (
        <LedgerSettingsContext value={settings}>
            <style>{accentCss(settings.accent)}</style>
            {settings.animatedCharts ? null : <style>{STATIC_CHARTS}</style>}
            <SidebarProvider className="app-shell ph-no-capture bg-app-page h-dvh min-h-0">
                <a
                    className="bg-foreground text-background focus:rounded-app-lg fixed top-3 left-3 z-50 -translate-y-24 px-3 py-2 text-sm font-semibold focus:translate-y-0"
                    href="#main"
                >
                    {skip}
                </a>
                <FlowRoot>
                    <PhoneDrawer />
                    <SidebarInset className="bg-app-page relative flex min-h-0 min-w-0 flex-1 flex-col">
                        <NavigationBar />
                        <div
                            className="group/main relative min-h-0 flex-1 [scrollbar-gutter:stable] overflow-x-hidden overflow-y-auto overscroll-contain outline-none"
                            data-scroll-restoration-id="dashboard-content"
                            id="main"
                            ref={forwardScrollKeys}
                            tabIndex={-1}
                        >
                            <MobileBar />
                            <Balances />
                            <StatusBars placement="shell" />
                            <ShellReady value>
                                {/* A page and its skeleton read the same lazy text, so a first visit suspends both.
                                    Without this boundary the navigation bar and the tab bar vanish with them. */}
                                <Suspense fallback={null}>{children}</Suspense>
                            </ShellReady>
                        </div>
                        <PhoneTabs />
                    </SidebarInset>
                </FlowRoot>
            </SidebarProvider>
        </LedgerSettingsContext>
    );
}
