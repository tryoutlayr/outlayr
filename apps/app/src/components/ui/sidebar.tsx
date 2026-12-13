// Adapted from PanelUI NavRail (MIT), web-v0.18.0
import { mergeProps } from "@base-ui/react/merge-props";
import { useRender } from "@base-ui/react/use-render";
import { useEventListener, useLatest, useWhen } from "@outlayr/shared/lifecycle";
import { Sheet } from "panelui-web/sheet";
import { createContext, isValidElement, useContext, useId, useState, useSyncExternalStore } from "react";
import type {
    ComponentProps,
    CSSProperties,
    FocusEvent as ReactFocusEvent,
    KeyboardEvent,
    MouseEvent as ReactMouseEvent,
    PointerEvent as ReactPointerEvent,
    ReactElement,
    ReactNode,
    ElementType as RenderElementType,
} from "react";

import { SheetContent } from "@/components/ui/sheet-content";
import { cn } from "@/lib/utils";

import { isRovingKey, railWidth, rovingIndex } from "./sidebar-geometry";

/** Draws a part as another element, or composes it with a component: `render={<a href="/" />}`. */
interface RenderProp<Tag extends RenderElementType> {
    render?: useRender.ComponentProps<Tag>["render"];
}

const EASE = "ease-[cubic-bezier(0.32,0.72,0,1)]";

const COLLAPSED_WIDTH = "3.5rem";

const ROOT = cn(
    "group/sidebar bg-app-rail relative isolate z-10 flex h-full w-(--sidebar-width) shrink-0 flex-col px-3.5",
    "text-foreground",
    `transition-[width,opacity,visibility] duration-300 motion-reduce:transition-none ${EASE}`,
    // The folded rail keeps enough room for a 32px control inside its 56px width.
    "data-[collapsed]:px-3",
    "data-[mobile]:h-full data-[mobile]:w-full data-[mobile]:px-4.5 data-[mobile]:py-3"
);

const HEADER = cn(
    "bg-app-rail flex h-16 shrink-0 items-center gap-2 px-2.25",
    "group-data-[collapsed]/sidebar:h-auto group-data-[collapsed]/sidebar:flex-col group-data-[collapsed]/sidebar:gap-1 group-data-[collapsed]/sidebar:py-2"
);

const CONTENT = "flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto overscroll-contain [scrollbar-width:thin]";

const FOOTER = "mt-auto flex shrink-0 flex-col bg-app-rail pt-2";

const GROUP = "flex shrink-0 flex-col gap-0.5";

const GROUP_LABEL = "relative flex h-8 shrink-0 items-center overflow-hidden px-3";

const GROUP_LABEL_TEXT =
    "text-muted-foreground text-app-caption min-w-0 flex-1 truncate font-medium tracking-[-0.01em]";

const ITEM = cn(
    // A row without `href` is a button, which centres its text by default.
    "group/item rounded-app-sm text-app-body relative z-10 flex h-9 w-full shrink-0 cursor-pointer items-center gap-3 px-3 text-start font-[450] tracking-[-0.018em] outline-none select-none",
    "text-app-ink hover:bg-app-hover transition-colors duration-150",
    "data-active:bg-app-selected data-active:text-app-tint data-active:hover:bg-app-selected data-active:font-[550]",
    "data-disabled:pointer-events-none data-disabled:opacity-40",
    "focus-visible:ring-ring focus-visible:ring-2 focus-visible:ring-inset",
    "data-[icons-only]:justify-center data-[icons-only]:gap-0 data-[icons-only]:px-0"
);

const ICON = cn(
    "flex size-4.5 shrink-0 items-center justify-center transition-colors duration-150",
    "[&_svg]:pointer-events-none [&_svg]:size-[18px]"
);

const ICON_IDLE = "text-app-quiet group-hover/item:text-app-ink";

const LABEL = cn(
    "max-w-full min-w-0 flex-1 truncate",
    `transition-[opacity,translate,max-width] duration-300 motion-reduce:transition-none ${EASE}`,
    "group-data-[icons-only]/item:pointer-events-none group-data-[icons-only]/item:max-w-0 group-data-[icons-only]/item:-translate-x-1 group-data-[icons-only]/item:opacity-0"
);

const BADGES = cn(
    "pointer-events-none ms-auto flex shrink-0 items-center gap-1",
    "group-data-[icons-only]/item:absolute group-data-[icons-only]/item:end-0.5 group-data-[icons-only]/item:top-0.5 group-data-[icons-only]/item:ms-0",
    "group-data-[icons-only]/item:[&>*+*]:hidden"
);

const BADGE = cn(
    "rounded-app-xs inline-flex h-5 min-w-5 shrink-0 items-center justify-center overflow-hidden px-1.5",
    "bg-app-fill text-muted-foreground text-app-micro font-medium tabular-nums",
    "group-data-[active]/item:bg-app-selected group-data-[active]/item:text-app-tint transition-colors duration-150",
    // Folded, the count is a dot: the label is gone and a number would have nowhere to sit.
    "group-data-[icons-only]/item:bg-app-tint group-data-[icons-only]/item:size-2 group-data-[icons-only]/item:min-w-0 group-data-[icons-only]/item:p-0 group-data-[icons-only]/item:text-[0px] group-data-[icons-only]/item:text-transparent"
);

const TOOLTIP =
    "pointer-events-none fixed z-50 origin-left -translate-y-1/2 rounded-md bg-foreground px-2 py-1 text-xs font-medium whitespace-nowrap text-background shadow-md";

const TRIGGER = cn(
    "text-muted-foreground inline-flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-lg outline-none",
    "hover:bg-foreground/[0.06] hover:text-foreground transition-[background-color,color,scale] duration-150",
    "focus-visible:ring-ring focus-visible:ring-2 focus-visible:ring-inset active:scale-95 motion-reduce:transition-none"
);

const TRIGGER_GLYPH = `size-4 transition-transform duration-300 motion-reduce:transition-none ${EASE}`;

const RAIL = cn(
    "absolute inset-y-6 end-0 z-30 hidden w-2 cursor-ew-resize touch-none rounded-full bg-transparent outline-none",
    "hover:bg-primary/30 focus-visible:bg-primary/30 transition-colors duration-150 motion-reduce:transition-none",
    "group-data-[mobile]/sidebar:hidden sm:block"
);

export interface SidebarState {
    /** Whether the rail is folded. In a drawer this is always `false`. */
    collapsed: boolean;
    /** Whether the rail is drawn as a drawer rather than in the layout. */
    mobile: boolean;
    /** Whether the drawer is open. */
    mobileOpen: boolean;
    setCollapsed: (next: boolean) => void;
    setMobileOpen: (open: boolean) => void;
    toggle: () => void;
}

const SidebarContext = createContext<SidebarState | null>(null);

/** Reads the rail's state, for a trigger in the page's own chrome or a part of the rail. */
export function useSidebar(): SidebarState {
    const context = useContext(SidebarContext);
    if (!context) {
        throw new Error("useSidebar must be used inside a <Sidebar.Provider>.");
    }
    return context;
}

/**
 * Whether the viewport is below a breakpoint, read in a way that is safe for a server render: the server
 * draws the wide layout, and the first client frame corrects it without a hydration mismatch.
 */
function useIsBelow(breakpoint: string): boolean {
    const subscribe = (onChange: () => void) => {
        if (typeof window === "undefined") {
            return () => undefined;
        }
        const query = window.matchMedia(`(width < ${breakpoint})`);
        query.addEventListener("change", onChange);
        return () => query.removeEventListener("change", onChange);
    };
    const read = () => typeof window !== "undefined" && window.matchMedia(`(width < ${breakpoint})`).matches;
    return useSyncExternalStore(subscribe, read, () => false);
}

export interface SidebarProviderProps extends Omit<ComponentProps<"div">, "className"> {
    /** Whether the rail is folded. Pass it with `onCollapsedChange` to hold the state yourself. */
    collapsed?: boolean;
    /** Called when the rail asks to fold or unfold. */
    onCollapsedChange?: (collapsed: boolean) => void;
    /** The fold the first frame paints, read from a cookie on the server. Default open. */
    defaultCollapsed?: boolean;
    /** The key that folds the rail from anywhere on the page. `false` turns it off. Default `'b'`. */
    shortcutKey?: string | false;
    /** The viewport width below which the rail is a drawer. Default `'48rem'`. */
    mobileBreakpoint?: string;
    className?: string;
}

/**
 * Holds the rail's state for a whole screen, so a trigger in the page's own top bar can fold it and the saved
 * preference paints on the first frame.
 */
function SidebarProvider({
    collapsed: collapsedProp,
    onCollapsedChange,
    defaultCollapsed = false,
    shortcutKey = "b",
    mobileBreakpoint = "48rem",
    className,
    children,
    ...props
}: SidebarProviderProps) {
    const [inner, setInner] = useState(defaultCollapsed);
    const [mobileOpen, setMobileOpen] = useState(false);
    const mobile = useIsBelow(mobileBreakpoint);
    const collapsed = collapsedProp ?? inner;
    // The Ref suffix tells the compiler this is a ref, so `.current` stays out of the callbacks' cache keys.
    const latestRef = useLatest({ collapsed, controlled: collapsedProp !== undefined, onCollapsedChange });

    const setCollapsed = (next: boolean) => {
        const { collapsed: current, controlled, onCollapsedChange: notify } = latestRef.current;
        if (!controlled) {
            setInner(next);
        }
        if (next !== current) {
            notify?.(next);
        }
    };

    const toggle = () => {
        if (mobile) {
            setMobileOpen((open) => !open);
        } else {
            setCollapsed(!latestRef.current.collapsed);
        }
    };

    // The shortcut belongs to the shell, not to focus: it works from anywhere on the page, but not from
    // inside a field where the letter is being typed.
    const shortcut = shortcutKey === false ? null : shortcutKey.toLowerCase();
    useEventListener(
        (listener) => {
            if (shortcut === null) {
                return () => undefined;
            }
            window.addEventListener("keydown", listener);
            return () => window.removeEventListener("keydown", listener);
        },
        (event: globalThis.KeyboardEvent) => {
            if (shortcut === null || event.defaultPrevented) {
                return;
            }
            if (!(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey) {
                return;
            }
            if (event.key.toLowerCase() !== shortcut) {
                return;
            }
            const { target } = event;
            if (target instanceof HTMLElement) {
                if (target.isContentEditable) {
                    return;
                }
                if (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT") {
                    return;
                }
            }
            event.preventDefault();
            toggle();
        },
        [shortcut]
    );

    const value: SidebarState = { collapsed, mobile, mobileOpen, setCollapsed, setMobileOpen, toggle };

    return (
        <div
            {...props}
            className={cn("flex min-h-svh w-full", className)}
            data-collapsed={collapsed ? "" : undefined}
            data-mobile={mobile ? "" : undefined}
            data-slot="sidebar-provider"
        >
            {/* oxlint-disable-next-line react/jsx-no-constructed-context-values -- the compiler caches this value, and no-manual-memo bans useMemo. */}
            <SidebarContext value={value}>{children}</SidebarContext>
        </div>
    );
}

export interface SidebarProps extends Omit<ComponentProps<"nav">, "className"> {
    /** Its width open, as any CSS length. Default `15rem`. */
    expandedWidth?: string;
    className?: string;
}

/**
 * The rail. It is a `<nav>` landmark, so give it an `aria-label` that says which set of destinations it holds
 * when the page has more than one.
 */
function SidebarRoot({
    expandedWidth = "15rem",
    className,
    style,
    children,
    "aria-label": ariaLabel = "Navigation",
    ...props
}: SidebarProps) {
    const parent = useSidebar();
    // In a drawer the rail is always drawn open; the fold is the page's, not the drawer's.
    const collapsed = parent.mobile ? false : parent.collapsed;
    const { mobile, mobileOpen, setCollapsed, setMobileOpen, toggle } = parent;

    const value: SidebarState = { collapsed, mobile, mobileOpen, setCollapsed, setMobileOpen, toggle };
    const width: CSSProperties & { "--sidebar-width": string } = {
        ...style,
        "--sidebar-width": railWidth(collapsed, expandedWidth, COLLAPSED_WIDTH),
    };

    const nav = (
        <nav
            {...props}
            aria-label={ariaLabel}
            className={cn(ROOT, className)}
            data-collapsed={collapsed ? "" : undefined}
            data-mobile={mobile ? "" : undefined}
            data-slot="sidebar"
            style={width}
        >
            {/* oxlint-disable-next-line react/jsx-no-constructed-context-values -- the compiler caches this value, and no-manual-memo bans useMemo. */}
            <SidebarContext value={value}>{children}</SidebarContext>
        </nav>
    );

    if (!mobile) {
        return nav;
    }

    return (
        <Sheet onOpenChange={setMobileOpen} open={mobileOpen} side="left">
            <SheetContent
                aria-label={ariaLabel}
                className="w-[18rem] max-w-[85vw] bg-transparent p-0"
                data-slot="sidebar-drawer"
                showClose={false}
                showGrabber={false}
            >
                {nav}
            </SheetContent>
        </Sheet>
    );
}

export interface SidebarHeaderProps extends Omit<ComponentProps<"div">, "className"> {
    className?: string;
}

function SidebarHeader({ className, children, ...props }: SidebarHeaderProps) {
    return (
        <div {...props} className={cn(HEADER, className)} data-slot="sidebar-header">
            {children}
        </div>
    );
}

export interface SidebarContentProps extends Omit<ComponentProps<"div">, "className"> {
    className?: string;
}

/** The destinations between the header and the footer. The rail scrolls when they outgrow it. */
function SidebarContent({ className, children, ...props }: SidebarContentProps) {
    return (
        <div {...props} className={cn(CONTENT, className)} data-slot="sidebar-content">
            {children}
        </div>
    );
}

export interface SidebarFooterProps extends Omit<ComponentProps<"div">, "className"> {
    className?: string;
}

/** The bottom of the rail: accounts, settings and the user, held against the floor. */
function SidebarFooter({ className, children, ...props }: SidebarFooterProps) {
    return (
        <div {...props} className={cn(FOOTER, className)} data-slot="sidebar-footer">
            {children}
        </div>
    );
}

export interface SidebarGroupProps extends Omit<ComponentProps<"div">, "className"> {
    /** The heading over the group. Folded, it becomes a divider and stays the group's name. */
    label?: ReactNode;
    className?: string;
}

/** A set of destinations under one heading. The heading is optional. */
function SidebarGroup({ label, className, children, ...props }: SidebarGroupProps) {
    const labelId = useId();
    return (
        <div
            {...props}
            aria-labelledby={label ? labelId : undefined}
            className={cn(GROUP, className)}
            data-slot="sidebar-group"
            role={label ? "group" : undefined}
        >
            {label ? (
                <div className={GROUP_LABEL} data-slot="sidebar-group-label">
                    <span className={GROUP_LABEL_TEXT} id={labelId}>
                        {label}
                    </span>
                </div>
            ) : null}
            {children}
        </div>
    );
}

export interface SidebarTriggerProps extends Omit<ComponentProps<"button">, "className"> {
    /** What it is called when the rail is folded and pressing it opens it. Default "Expand navigation". */
    expandLabel?: string;
    /** What it is called when the rail is open and pressing it folds it. Default "Collapse navigation". */
    collapseLabel?: string;
    className?: string;
}

/**
 * Folds and unfolds the rail, or opens and closes the drawer on a phone. Its glyph follows: a sidebar that
 * turns as the rail folds, and a menu or a close mark for the drawer.
 */
function SidebarTrigger({
    collapseLabel = "Collapse navigation",
    expandLabel = "Expand navigation",
    className,
    children,
    render,
    ...props
}: SidebarTriggerProps & RenderProp<"button">) {
    const { collapsed, mobile, mobileOpen, toggle } = useSidebar();
    const expanded = mobile ? mobileOpen : !collapsed;
    let glyph: ReactNode = (
        <>
            <rect height="16" rx="3" width="18" x="3" y="4" />
            <path d="M9 4v16" />
            <path d="m15.5 9.5-2.5 2.5 2.5 2.5" />
        </>
    );
    if (mobile) {
        glyph = mobileOpen ? <path d="M6 6l12 12M18 6 6 18" /> : <path d="M4 7h16M4 12h16M4 17h16" />;
    }
    return useRender({
        defaultTagName: "button",
        props: mergeProps(
            {
                "aria-expanded": expanded,
                "aria-label": expanded ? collapseLabel : expandLabel,
                "data-slot": "sidebar-trigger",
                "data-state": expanded ? "open" : "closed",
                children: children ?? (
                    <svg
                        aria-hidden="true"
                        className={cn(TRIGGER_GLYPH, !mobile && collapsed && "rotate-180")}
                        fill="none"
                        stroke="currentColor"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeWidth={1.7}
                        viewBox="0 0 24 24"
                    >
                        {glyph}
                    </svg>
                ),
                // A rendered element brings its own box; the slot would override its size.
                className: render ? className : cn(TRIGGER, className),
                onClick: toggle,
                type: "button",
            },
            props
        ),
        render,
    });
}

export interface SidebarRailProps extends Omit<ComponentProps<"button">, "className"> {
    /** What the handle is called. Default "Toggle navigation". */
    label?: string;
    className?: string;
}

/**
 * A thin grab handle down the rail's outer edge. It is a pointer affordance, not a second control in the tab
 * order: the trigger is the one a keyboard uses.
 */
function SidebarRail({ label = "Toggle navigation", className, ...props }: SidebarRailProps) {
    const { toggle } = useSidebar();
    return (
        <button
            {...props}
            aria-label={label}
            className={cn(RAIL, className)}
            data-slot="sidebar-rail"
            onClick={toggle}
            tabIndex={-1}
            title={label}
            type="button"
        />
    );
}

/** The badge's count, which folded joins the row's name because the badge itself becomes a dot. */
type SidebarBadgeText = string | number;

export interface SidebarBadgeProps extends Omit<ComponentProps<"span">, "children" | "className"> {
    children?: SidebarBadgeText;
    className?: string;
}

/** The count in a sidebar: a number beside the label, a dot on the icon when folded. */
function SidebarBadge({ className, children, ...props }: SidebarBadgeProps) {
    const { collapsed } = useSidebar();
    return (
        <span
            {...props}
            aria-hidden={collapsed || undefined}
            className={cn(BADGE, className)}
            data-slot="sidebar-badge"
        >
            {children}
        </span>
    );
}

/** Pulls the badges out of an item's children; everything else is the label, which is free to truncate. */
function splitItemChildren(children: ReactNode) {
    const label: ReactNode[] = [];
    const badges: ReactElement<{ children?: SidebarBadgeText }>[] = [];
    for (const part of Array.isArray(children) ? children : [children]) {
        if (isValidElement<{ children?: SidebarBadgeText }>(part) && part.type === SidebarBadge) {
            badges.push(part);
        } else {
            label.push(part);
        }
    }
    return { badges, label: label.length === 1 ? label[0] : label };
}

function stopEvent(event: ReactMouseEvent<HTMLElement>) {
    event.preventDefault();
    event.stopPropagation();
}

/**
 * Arrow keys move focus down the rail, wrapping at the ends and stepping over disabled rows; Home and End go
 * to the first and last. A chord belongs to the browser or the system.
 */
function onRowKeyDown(event: KeyboardEvent<HTMLElement>) {
    if (event.defaultPrevented) {
        return;
    }
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) {
        return;
    }
    if (!isRovingKey(event.key)) {
        return;
    }
    const host = event.currentTarget.closest<HTMLElement>('[data-slot="sidebar"]');
    if (!host) {
        return;
    }
    const rows = [...host.querySelectorAll<HTMLElement>('[data-slot="sidebar-item"]')];
    const current = rows.indexOf(event.currentTarget);
    if (current === -1) {
        return;
    }
    const next = rovingIndex(
        event.key,
        current,
        rows.map((each) => each.getAttribute("aria-disabled") === "true" || each.hasAttribute("disabled"))
    );
    if (next === null) {
        return;
    }
    event.preventDefault();
    rows[next]?.focus();
}

export interface SidebarItemProps extends Omit<ComponentProps<"a">, "href" | "className" | "children"> {
    /** Where it goes. With it the row is an anchor; without it, a button. */
    href?: string;
    /** Whether this is the page the reader is on. Sets `aria-current="page"`. */
    active?: boolean;
    /** Draws the row unavailable: it cannot be chosen, and the arrow keys step over it. */
    disabled?: boolean;
    /** The mark before the label: what remains, with the label, when the rail folds. */
    icon?: ReactNode;
    /** What a screen reader calls the row folded, and what the folded tooltip shows. */
    label?: string;
    className?: string;
    children?: ReactNode;
}

/**
 * One destination: an icon, a label and optionally a `Sidebar.Badge`. It is an anchor with `href` and a button
 * without one, so a router can draw links and a one-off action can be a button without a second part.
 */
function SidebarItem({
    href,
    active = false,
    disabled = false,
    icon,
    label: name,
    className,
    children,
    render,
    ...props
}: SidebarItemProps & RenderProp<"a">) {
    const { collapsed, mobile, setMobileOpen } = useSidebar();
    const iconsOnly = collapsed;
    const [tooltipAt, setTooltipAt] = useState<{ top: number; left?: number; right?: number } | null>(null);
    if (!iconsOnly && tooltipAt !== null) {
        setTooltipAt(null);
    }
    useWhen(tooltipAt !== null, () => {
        const hide = () => setTooltipAt(null);
        window.addEventListener("scroll", hide, true);
        window.addEventListener("resize", hide);
        return () => {
            window.removeEventListener("scroll", hide, true);
            window.removeEventListener("resize", hide);
        };
    });
    const { badges, label: labelChildren } = splitItemChildren(children);
    // Folded, a badge is a dot hidden from assistive technology, so its count joins the row's name.
    const badgeText = badges
        .map((badge) => String(badge.props.children ?? ""))
        .filter((text) => text.length > 0)
        .join(", ");
    const foldedName = name && badgeText ? `${name}, ${badgeText}` : name;
    const { onClick, ...rest } = props;

    // A folded label is placed against the viewport: the rail is a scroll container and would clip it.
    const showTooltip = (node: HTMLElement) => {
        if (!iconsOnly || !name) {
            return;
        }
        const rect = node.getBoundingClientRect();
        const top = rect.top + rect.height / 2;
        const rtl = getComputedStyle(node).direction === "rtl";
        setTooltipAt(rtl ? { right: window.innerWidth - rect.left + 8, top } : { left: rect.right + 8, top });
    };

    return useRender({
        defaultTagName: href === undefined ? "button" : "a",
        props: mergeProps(
            {
                "aria-current": active ? "page" : undefined,
                "aria-disabled": disabled || undefined,
                "aria-label": iconsOnly && foldedName ? foldedName : undefined,
                children: (
                    <>
                        {icon ? (
                            <span
                                aria-hidden="true"
                                className={cn(ICON, active ? "text-app-tint" : ICON_IDLE)}
                                data-slot="sidebar-icon"
                            >
                                {icon}
                            </span>
                        ) : null}
                        <span aria-hidden={iconsOnly || undefined} className={LABEL} data-slot="sidebar-label">
                            {labelChildren}
                        </span>
                        {badges.length > 0 ? (
                            <span className={BADGES} data-slot="sidebar-badges">
                                {badges}
                            </span>
                        ) : null}
                        {iconsOnly && name && tooltipAt ? (
                            <span aria-hidden="true" className={TOOLTIP} data-slot="sidebar-tooltip" style={tooltipAt}>
                                {name}
                            </span>
                        ) : null}
                    </>
                ),
                className: cn(ITEM, className),
                "data-active": active ? "" : undefined,
                "data-disabled": disabled ? "" : undefined,
                "data-icons-only": iconsOnly ? "" : undefined,
                "data-slot": "sidebar-item",
                disabled: href === undefined ? disabled : undefined,
                href,
                onBlur: () => setTooltipAt(null),
                onClick: (event: ReactMouseEvent<HTMLAnchorElement>) => {
                    if (disabled) {
                        stopEvent(event);
                        return;
                    }
                    onClick?.(event);
                    if (mobile) {
                        setMobileOpen(false);
                    }
                },
                onFocus: (event: ReactFocusEvent<HTMLElement>) => showTooltip(event.currentTarget),
                onKeyDown: onRowKeyDown,
                onPointerEnter: (event: ReactPointerEvent<HTMLElement>) => showTooltip(event.currentTarget),
                onPointerLeave: () => setTooltipAt(null),
                tabIndex: disabled ? -1 : undefined,
                type: href === undefined ? "button" : undefined,
            },
            rest
        ),
        render,
    });
}

export const Sidebar = Object.assign(SidebarRoot, {
    Badge: SidebarBadge,
    Content: SidebarContent,
    Footer: SidebarFooter,
    Group: SidebarGroup,
    Header: SidebarHeader,
    Item: SidebarItem,
    Provider: SidebarProvider,
    Rail: SidebarRail,
    Trigger: SidebarTrigger,
});
