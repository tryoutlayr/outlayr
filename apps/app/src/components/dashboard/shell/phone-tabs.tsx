import { HugeiconsIcon } from "@hugeicons/react";
import { useLayoutMirror, useOnMount } from "@outlayr/shared/lifecycle";
import { Link, useLocation } from "@tanstack/react-router";
import { useRef } from "react";
import type { PointerEvent } from "react";
import { useIntlayer } from "react-intlayer";

import {
    ACTIVE_ICON_STROKE,
    AccountsActiveIcon,
    AccountsIcon,
    DashboardActiveIcon,
    DashboardIcon,
    InsightsActiveIcon,
    InsightsIcon,
    MoreActiveIcon,
    MoreIcon,
    TransactionsActiveIcon,
    TransactionsIcon,
} from "#nav-icons";
import { GlassLens, GlassSurface } from "@/components/ui/glass";
import type { GlassMotion } from "@/components/ui/glass";
import { useSidebar } from "@/components/ui/sidebar";

import { useReviewCount } from "./review-count";

import "./navigation.css";

const tabs = [
    { to: "/", icon: DashboardIcon, selected: DashboardActiveIcon },
    { to: "/transactions", icon: TransactionsIcon, selected: TransactionsActiveIcon },
    { to: "/accounts", icon: AccountsIcon, selected: AccountsActiveIcon },
    { to: "/insights", icon: InsightsIcon, selected: InsightsActiveIcon },
    { to: null, icon: MoreIcon, selected: MoreActiveIcon },
] as const;
const MORE = tabs.length - 1;

/** The bar's own padding, `p-1`. */
const INSET = 4;
/** The bar's height at the default text size, for the server's page. The measured height then overrides it inline. */
const ROOM = ":root{--phone-tabs:calc(62px + max(14px, env(safe-area-inset-bottom)))}";
/**
 * A route transition lifts the page out of the root picture and draws it on top. The bar needs a picture of its own
 * to stay above it, and only the live one, so the pill travels rather than cross-fades. Always rendered: a page
 * without the bar would drop the rules while its old picture still fades.
 */
const ABOVE_PAGE =
    "[data-phone-tabs] .app-glass{view-transition-name:phone-tabs}::view-transition-group(phone-tabs){border-radius:var(--radius-app-3xl)}::view-transition-old(phone-tabs){display:none}::view-transition-new(phone-tabs){animation:none}";
/** How far above or below the bar a drag may end and still pick a tab. */
const REACH = 32;

function boxOf(tab: HTMLElement) {
    return { x: tab.offsetLeft, y: tab.offsetTop, width: tab.offsetWidth, height: tab.offsetHeight };
}

function useTabLens(active: number) {
    const inset = useRef<HTMLDivElement>(null);
    const lens = useRef<GlassMotion>(null);
    const drag = useRef<{ id: number; start: number; moved: boolean } | null>(null);

    function home() {
        return inset.current?.querySelector<HTMLElement>("[data-current]");
    }

    useLayoutMirror([active], () => {
        const tab = home();
        if (tab) {
            lens.current?.to(boxOf(tab));
        }
    });

    useOnMount(() => {
        const node = inset.current;
        if (!node) {
            return;
        }
        const root = document.documentElement;
        const resize = new ResizeObserver(() => {
            root.style.setProperty("--phone-tabs", `${node.offsetHeight}px`);
            const tab = home();
            if (tab && !drag.current?.moved) {
                lens.current?.to(boxOf(tab));
            }
        });
        resize.observe(node, { box: "border-box" });
        for (const tab of node.querySelectorAll("[data-destination]")) {
            resize.observe(tab);
        }
        return () => {
            resize.disconnect();
            root.style.removeProperty("--phone-tabs");
        };
    });

    function onPointerDown(event: PointerEvent<HTMLDivElement>) {
        // A mouse and a finger are both primary. Whichever is dragging keeps the glass.
        if (
            !drag.current?.moved &&
            event.isPrimary &&
            event.button === 0 &&
            !event.metaKey &&
            !event.ctrlKey &&
            !event.shiftKey &&
            !event.altKey
        ) {
            drag.current = { id: event.pointerId, start: event.clientX, moved: false };
        }
    }

    function onPointerMove(event: PointerEvent<HTMLDivElement>) {
        const pointer = drag.current;
        if (!pointer || pointer.id !== event.pointerId || event.buttons !== 1) {
            return;
        }
        const rail = event.currentTarget;
        const tab = home();
        if (!tab) {
            return;
        }
        if (!pointer.moved) {
            if (Math.abs(event.clientX - pointer.start) < 6) {
                return;
            }
            pointer.moved = true;
            rail.setPointerCapture(event.pointerId);
        }
        const box = boxOf(tab);
        const x = event.clientX - rail.getBoundingClientRect().left - box.width / 2;
        const last = rail.clientWidth - box.width - INSET;
        lens.current?.to({ ...box, x: Math.max(INSET, Math.min(last, x)) });
    }

    function finish(event: PointerEvent<HTMLDivElement>) {
        // Touch implicitly captures the link first. Its loss of capture bubbles when the rail takes over.
        if (event.type === "lostpointercapture" && event.target !== event.currentTarget) {
            return;
        }
        const pointer = drag.current;
        if (pointer?.id !== event.pointerId) {
            return;
        }
        drag.current = null;
        if (!pointer.moved) {
            return;
        }
        // Head home first: an accepted click retargets the lens before the next frame, a blocked one never does.
        const tab = home();
        if (tab) {
            lens.current?.to(boxOf(tab));
        }
        const rail = event.currentTarget;
        const rect = rail.getBoundingClientRect();
        if (event.type !== "pointerup" || event.clientY < rect.top - REACH || event.clientY > rect.bottom + REACH) {
            return;
        }
        const targets = [...rail.querySelectorAll<HTMLElement>("[data-destination]")];
        const under = targets.find((item) => event.clientX < item.getBoundingClientRect().right) ?? targets.at(-1);
        under?.click();
    }

    return {
        inset,
        lens,
        handlers: {
            onPointerDown,
            onPointerMove,
            onPointerUp: finish,
            onPointerCancel: finish,
            onLostPointerCapture: finish,
        },
    };
}

function TabBar({ section }: { section: number }) {
    const { filters, nav } = useIntlayer("dashboard");
    const { openMobile, setOpenMobile } = useSidebar();
    const active = openMobile ? MORE : section;
    const { inset, lens, handlers } = useTabLens(active);
    const { review } = useIntlayer("dashboard-ledger");
    const toReview = useReviewCount();
    const labels = [nav.start, nav.log, nav.accounts, nav.stats, filters.more];
    return (
        <nav aria-label={nav.label.value} data-phone-tabs="" className="fixed inset-x-0 bottom-0 z-30 lg:hidden">
            <style>{ROOM}</style>
            <div ref={inset}>
                <GlassSurface
                    className="pointer-events-auto flex touch-pan-y items-stretch p-1 select-none"
                    {...handlers}
                >
                    <GlassLens
                        animated
                        className="rounded-app-2xl"
                        height={0}
                        kind="selection"
                        motionRef={lens}
                        width={0}
                        x={0}
                        y={0}
                    />
                    {tabs.map(({ to, icon, selected }, index) => {
                        const current = index === active;
                        const props = {
                            className:
                                "focus-visible:ring-app-tint relative flex flex-col items-center justify-center gap-0.5 rounded-app-2xl py-1 font-semibold outline-none focus-visible:ring-2 data-current:text-app-on-selected",
                            "data-current": current ? "" : undefined,
                            "data-destination": "",
                        };
                        const content = (
                            <>
                                <HugeiconsIcon
                                    icon={current ? selected : icon}
                                    size={21}
                                    strokeWidth={current ? ACTIVE_ICON_STROKE : 1.6}
                                />
                                <span className="max-w-full text-center leading-tight wrap-anywhere">
                                    {labels[index]}
                                </span>
                                {to === "/transactions" && toReview ? (
                                    <>
                                        <span className="sr-only">{`${review.dot.value} · ${toReview}`}</span>
                                        <span
                                            aria-hidden="true"
                                            className="bg-app-count text-app-on-count font-app-mono absolute start-[calc(50%+7px)] top-0.5 min-w-4 rounded-full px-1 text-center text-[length:inherit] leading-4 tabular-nums"
                                        >
                                            {toReview > 99 ? "99+" : toReview}
                                        </span>
                                    </>
                                ) : null}
                            </>
                        );
                        return to ? (
                            <Link
                                key={to}
                                {...props}
                                activeOptions={{ exact: to === "/", includeSearch: false }}
                                draggable={false}
                                to={to}
                            >
                                {content}
                            </Link>
                        ) : (
                            <button
                                key="more"
                                {...props}
                                type="button"
                                aria-current={section === MORE ? "page" : undefined}
                                aria-expanded={openMobile}
                                aria-haspopup="dialog"
                                onClick={(event) => {
                                    // The drawer hands focus back here. Safari and a drag click it without focusing it.
                                    event.currentTarget.focus({ preventScroll: true });
                                    setOpenMobile(true);
                                }}
                            >
                                {content}
                            </button>
                        );
                    })}
                </GlassSurface>
            </div>
        </nav>
    );
}

const sectionOf = ({ pathname }: { pathname: string }) => `/${pathname.split("/")[1] ?? ""}`;

/** Import is a flow of its own, so it keeps the whole screen and the full drawer. */
export function usePhoneTabs() {
    const { isMobile } = useSidebar();
    const importing = useLocation({ select: (location) => sectionOf(location) === "/import" });
    return isMobile && !importing;
}

export function PhoneTabs() {
    const shown = usePhoneTabs();
    const section = useLocation({ select: sectionOf });
    const index = tabs.findIndex(({ to }) => to === section);
    return (
        <>
            <style>{ABOVE_PAGE}</style>
            {shown ? <TabBar section={index === -1 ? MORE : index} /> : null}
        </>
    );
}
