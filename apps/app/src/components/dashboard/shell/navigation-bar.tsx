import Search01Icon from "@hugeicons/core-free-icons/Search01Icon";
import { HugeiconsIcon } from "@hugeicons/react";
import { Link, useLocation } from "@tanstack/react-router";
import { useState } from "react";
import { useIntlayer } from "react-intlayer";

import { ProfileSwitcher } from "@/components/dashboard/profile/switcher";
import { LogoMark } from "@/components/logo-mark";
import { Button } from "@/components/ui/button";
import { GlassSurface } from "@/components/ui/glass";
import { Kbd } from "@/components/ui/kbd";
import { NavigationMenu, NavigationMenuList, NavigationMenuViewport } from "@/components/ui/navigation-menu";
import { useBarCounts } from "@/lib/bar-counts";

import { AccountButton, NotificationsBell } from "./account-menu";
import { BarLink, BarMarker, BarPanel } from "./bar-item";
import type { BarSection } from "./bar-item";
import { AccountsPanel, InsightsPanel, PlanPanel, ToolsPanel } from "./bar-panels";
import { useDueCount } from "./notifications";
import { setPaletteOpen } from "./palette-open";
import { Waiting } from "./panel";
import { useReviewCount } from "./review-count";
import { sectionOf } from "./section";
import type { Section } from "./section";
import { SyncMark } from "./sync-mark";

const PLACE: Record<Section, BarSection> = {
    accounts: "accounts",
    budgets: "plan",
    debts: "plan",
    goals: "plan",
    import: "tools",
    insights: "insights",
    installments: "plan",
    recurring: "plan",
    rules: "tools",
    settings: "tools",
    transactions: "transactions",
};

const SECTIONS: readonly BarSection[] = ["home", "transactions", "accounts", "plan", "insights", "tools"];

/** The page passes under the bar, and a route transition would lift the page's picture over it. See `phone-tabs`. */
const ABOVE_PAGE =
    "[data-app-bar]{view-transition-name:app-bar}::view-transition-old(app-bar){display:none}::view-transition-new(app-bar){animation:none}";

/** Every menu opens this far from its button, which leaves the same gap under the bar. */
const BELOW = { button: 19, tall: 17 };

const COUNT = "font-app-mono text-app-label tabular-nums";

function ReviewCount({ count }: { count: number }) {
    const { review } = useIntlayer("dashboard-ledger");
    return (
        <Link
            aria-label={`${review.dot.value} · ${count}`}
            className={`${COUNT} hover:bg-app-highlight rounded-app-xs -ms-(--bar-gap) me-(--bar-gap) px-1 py-0.5 font-medium`}
            search={{ span: "all", type: "review" }}
            to="/transactions"
        >
            {count > 99 ? "99+" : count}
        </Link>
    );
}

/** What the bar does besides taking you somewhere. */
function Controls() {
    const { nav } = useIntlayer("dashboard");
    return (
        <div className="ms-auto flex min-w-0 items-center gap-1 xl:gap-2">
            <Button
                className="text-muted-foreground hover:text-app-ink max-xl:hover:bg-app-highlight gap-2 font-normal max-xl:size-9 max-xl:border-transparent max-xl:bg-transparent max-xl:px-0 xl:w-40 xl:justify-start min-[90rem]:w-48"
                onClick={() => setPaletteOpen(true)}
                variant="outline"
            >
                <HugeiconsIcon className="shrink-0" icon={Search01Icon} size={16} strokeWidth={1.6} />
                <span className="flex-1 truncate text-start max-xl:sr-only">{nav.search.value}</span>
                <Kbd className="text-muted-foreground border-0 bg-transparent px-0 max-xl:hidden pointer-coarse:hidden">
                    ⌘K
                </Kbd>
            </Button>
            <SyncMark />
            <ProfileSwitcher
                align="end"
                sideOffset={BELOW.button}
                render={
                    // The narrow bar spends the house's room on the name, which is what gives way first.
                    <Button
                        className="text-app-ink min-w-0 shrink justify-start gap-2 px-2 text-start max-xl:gap-1 max-xl:[&>svg:first-child]:hidden"
                        variant="ghost"
                    />
                }
            />
            <NotificationsBell sideOffset={BELOW.button} />
            <AccountButton sideOffset={BELOW.tall} />
        </div>
    );
}

function Menu() {
    const [open, setOpen] = useState<string | null>(null);
    const section = useLocation({ select: ({ pathname }) => sectionOf(pathname) });
    const here = section === null ? "home" : PLACE[section];
    const { nav } = useIntlayer("dashboard");
    const { due, review } = useBarCounts(useReviewCount(), useDueCount());
    const props = (name: BarSection) => ({ current: here === name, section: name });
    const panel = (name: BarSection) => ({ ...props(name), open: open === name });
    const marked = SECTIONS.find((name) => name === open) ?? here;
    return (
        <NavigationMenu onValueChange={setOpen} render={<div />} value={open}>
            <GlassSurface className="text-app-body pointer-events-auto relative flex h-14 items-center gap-2 px-2 [--bar-gap:6px] xl:gap-3 xl:px-3 xl:[--bar-gap:10px]">
                <nav aria-label={nav.label.value} className="h-full">
                    <NavigationMenuList className="relative flex h-full items-center" data-bar-list>
                        <BarLink
                            {...props("home")}
                            label={nav.dashboard.value}
                            lead={<LogoMark className="text-app-tint size-6 shrink-0" />}
                            to="/"
                        />
                        <li aria-hidden="true" className="bg-app-edge mx-1.5 h-5 w-px xl:mx-2" />
                        <BarLink
                            {...props("transactions")}
                            aside={review > 0 ? <ReviewCount count={review} /> : null}
                            label={nav.transactions.value}
                            to="/transactions"
                        />
                        <BarPanel {...panel("accounts")} label={nav.accounts.value}>
                            <AccountsPanel onClose={() => setOpen(null)} />
                        </BarPanel>
                        <BarPanel
                            {...panel("plan")}
                            aside={
                                due > 0 ? (
                                    <Waiting>
                                        <span aria-hidden="true">{due}</span>
                                        <span className="sr-only">{nav.due({ count: String(due) })}</span>
                                    </Waiting>
                                ) : null
                            }
                            label={nav.plan.value}
                        >
                            <PlanPanel due={due} />
                        </BarPanel>
                        <BarPanel {...panel("insights")} label={nav.insights.value}>
                            <InsightsPanel />
                        </BarPanel>
                        <BarPanel {...panel("tools")} label={nav.tools.value}>
                            <ToolsPanel />
                        </BarPanel>
                        <BarMarker active={marked} />
                    </NavigationMenuList>
                </nav>
                <Controls />
            </GlassSurface>
            <NavigationMenuViewport className="pointer-events-auto" sideOffset={BELOW.tall} />
        </NavigationMenu>
    );
}

/** The desktop navigation. It floats over the page, which leaves it `--app-top-bar` of room. */
export function NavigationBar() {
    return (
        <>
            <style>{ABOVE_PAGE}</style>
            {/* As wide as the page beside its scrollbar gutter, so the two line up. */}
            <header
                className="pointer-events-none absolute inset-x-0 top-0 z-30 hidden [scrollbar-gutter:stable] overflow-hidden px-[calc(1.5rem+var(--app-side))] pt-3.5 pb-8 lg:block"
                data-app-bar
            >
                <Menu />
            </header>
        </>
    );
}
