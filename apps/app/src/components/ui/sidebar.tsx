import { mergeProps } from "@base-ui/react/merge-props";
import { useRender } from "@base-ui/react/use-render";
import { SidebarLeftIcon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { useLayoutMirror, useOnUnmount } from "@outlayr/shared/lifecycle";
import { useHotkey } from "@tanstack/react-hotkeys";
import { cva } from "class-variance-authority";
import type { VariantProps } from "class-variance-authority";
import * as React from "react";
import { flushSync } from "react-dom";

import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useIsMobile } from "@/hooks/use-mobile";
import { createSpring } from "@/lib/spring";
import { cn } from "@/lib/utils";

const SIDEBAR_WIDTH = "18.75rem";
const SIDEBAR_WIDTH_ICON = "3.25rem";

interface SidebarContextProps {
    state: "expanded" | "collapsed";
    open: boolean;
    setOpen: (open: boolean) => void;
    openMobile: boolean;
    setOpenMobile: (open: boolean) => void;
    isMobile: boolean;
    toggleSidebar: () => void;
}

const SidebarContext = React.createContext<SidebarContextProps | null>(null);

function useSidebar() {
    const context = React.useContext(SidebarContext);
    if (!context) {
        throw new Error("useSidebar must be used within a SidebarProvider.");
    }
    return context;
}

function useSidebarOptional() {
    return React.useContext(SidebarContext);
}

// Set on the parts marked `data-fold`, not the wrapper: the whole page would inherit it and restyle every frame.
function useFold(open: boolean) {
    const wrapper = React.useRef<HTMLDivElement>(null);
    const parts = React.useRef<Iterable<HTMLElement>>([]);
    const spring = React.useRef<ReturnType<typeof createSpring<"amount">>>(null);
    useLayoutMirror([open], () => {
        parts.current = wrapper.current?.querySelectorAll<HTMLElement>("[data-fold]") ?? [];
        const next = { amount: Number(open) };
        if (spring.current) {
            spring.current.to(next);
            return;
        }
        spring.current = createSpring(next, "glide", ({ amount }) => {
            for (const part of parts.current) {
                part.style.setProperty("--sidebar-open", String(amount));
                part.style.setProperty("--sidebar-accounts", `${amount}fr`);
            }
        });
    });
    useOnUnmount(() => spring.current?.stop());
    return wrapper;
}

function SidebarProvider({
    defaultOpen = true,
    open: openProp,
    onOpenChange: setOpenProp,
    className,
    style,
    children,
    ...props
}: React.ComponentProps<"div"> & {
    defaultOpen?: boolean;
    open?: boolean;
    onOpenChange?: (open: boolean) => void;
}) {
    const isMobile = useIsMobile();
    const [openMobile, setOpenMobile] = React.useState(false);
    // Widening the window unmounts the drawer without closing it, and it would reopen on the way back.
    if (openMobile && !isMobile) {
        setOpenMobile(false);
    }
    const [uncontrolledOpen, setUncontrolledOpen] = React.useState(defaultOpen);
    const open = openProp ?? uncontrolledOpen;
    const wrapper = useFold(open);

    const setOpen = (next: boolean) => {
        if (setOpenProp) {
            setOpenProp(next);
            return;
        }
        setUncontrolledOpen(next);
    };

    const toggleSidebar = () => {
        if (isMobile) {
            setOpenMobile((value) => !value);
            return;
        }
        setOpen(!open);
    };

    // Works from anywhere on the page, but not from inside a field where the letter is being typed.
    useHotkey(
        "Mod+B",
        () => {
            if (!isMobile && document.activeElement?.matches('[data-sidebar="trigger"]')) {
                toggleAndRefocus(toggleSidebar, open);
                return;
            }
            toggleSidebar();
        },
        { ignoreDefaultPrevented: true, ignoreInputs: true }
    );

    const state = open ? "expanded" : "collapsed";
    const contextValue: SidebarContextProps = {
        state,
        open,
        setOpen,
        isMobile,
        openMobile,
        setOpenMobile,
        toggleSidebar,
    };
    const styleVars: React.CSSProperties & { "--sidebar-width": string; "--sidebar-width-icon": string } = {
        "--sidebar-width": SIDEBAR_WIDTH,
        "--sidebar-width-icon": SIDEBAR_WIDTH_ICON,
        ...style,
    };

    return (
        // oxlint-disable-next-line react/jsx-no-constructed-context-values -- the compiler caches this value, and useMemo is banned here.
        <SidebarContext.Provider value={contextValue}>
            <div
                ref={wrapper}
                data-slot="sidebar-wrapper"
                style={styleVars}
                className={cn("group/sidebar-wrapper flex min-h-svh w-full", className)}
                {...props}
            >
                {children}
            </div>
        </SidebarContext.Provider>
    );
}

/** Only the floating, left, icon-folding sidebar the shell uses; every other variant's classes cost CSS budget. */
function Sidebar({
    className,
    children,
    dir,
    "aria-label": ariaLabel = "Navigation",
    ...props
}: React.ComponentProps<"nav">) {
    const { isMobile, state, openMobile, setOpenMobile } = useSidebar();

    if (isMobile) {
        return (
            <Sheet open={openMobile} onOpenChange={setOpenMobile}>
                <SheetContent
                    dir={dir}
                    data-sidebar="sidebar"
                    data-slot="sidebar"
                    data-mobile="true"
                    className="bg-sidebar text-sidebar-foreground border-sidebar-border w-[min(19.5rem,calc(100vw-5rem))] gap-0 p-0 pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]"
                >
                    <SheetHeader className="sr-only">
                        <SheetTitle>{ariaLabel}</SheetTitle>
                    </SheetHeader>
                    <nav
                        aria-label={ariaLabel}
                        data-slot="sidebar-container"
                        className={cn("flex h-full w-full", className)}
                        {...props}
                    >
                        <div data-slot="sidebar-inner" className="text-sidebar-foreground flex size-full flex-col">
                            {children}
                        </div>
                    </nav>
                </SheetContent>
            </Sheet>
        );
    }

    return (
        <div
            className="group peer text-sidebar-foreground relative hidden shrink-0 lg:block"
            data-fold={state}
            data-state={state}
            data-collapsible={state === "collapsed" ? "icon" : ""}
            data-slot="sidebar"
        >
            <nav
                aria-label={ariaLabel}
                data-desktop-sidebar
                data-slot="sidebar-container"
                className={cn("absolute inset-0 z-10 flex p-3", className)}
                {...props}
            >
                <div
                    data-sidebar="sidebar"
                    data-slot="sidebar-inner"
                    className="bg-sidebar text-sidebar-foreground ring-sidebar-border rounded-app-xl flex size-full flex-col overflow-hidden shadow-(--shadow-app-popover) ring-1"
                >
                    {children}
                </div>
            </nav>
        </div>
    );
}

/** The fold hides the pressed trigger, so focus moves to the one that replaces it. */
function toggleAndRefocus(toggle: () => void, wasExpanded: boolean) {
    flushSync(toggle);
    const target = wasExpanded
        ? document.querySelector<HTMLElement>('[data-slot="workspace-bar"] [data-sidebar="trigger"]')
        : document.querySelector<HTMLElement>('[data-slot="sidebar-header"] [data-sidebar="trigger"]');
    target?.focus();
}

function SidebarTrigger({
    className,
    onClick,
    label,
    children,
    ...props
}: Omit<Extract<React.ComponentProps<typeof Button>, { look?: "app" }>, "children"> & {
    children?: React.ReactNode;
    label?: string;
}) {
    // Onboarding's bare shell renders page headers with no sidebar to open.
    const sidebar = useSidebarOptional();
    if (!sidebar) {
        return null;
    }
    const { isMobile, openMobile, state, toggleSidebar } = sidebar;
    const expanded = isMobile ? openMobile : state === "expanded";

    return (
        <Button
            data-sidebar="trigger"
            aria-expanded={expanded}
            type="button"
            variant="ghost"
            size="icon-sm"
            className={cn("text-muted-foreground hover:text-app-ink", className)}
            onClick={(event, details) => {
                onClick?.(event, details);
                if (isMobile) {
                    toggleSidebar();
                    return;
                }
                toggleAndRefocus(toggleSidebar, expanded);
            }}
            {...props}
        >
            {children ?? <HugeiconsIcon icon={SidebarLeftIcon} strokeWidth={1.6} />}
            <span className="sr-only">{label ?? "Toggle sidebar"}</span>
        </Button>
    );
}

function SidebarInset({ className, ...props }: React.ComponentProps<"div">) {
    return (
        <div
            data-slot="sidebar-inset"
            className={cn("bg-background relative flex w-full flex-1 flex-col", className)}
            {...props}
        />
    );
}

function SidebarHeader({ className, ...props }: React.ComponentProps<"div">) {
    return (
        <div
            data-slot="sidebar-header"
            data-sidebar="header"
            className={cn("flex flex-col gap-2 p-2", className)}
            {...props}
        />
    );
}

function SidebarFooter({ className, ...props }: React.ComponentProps<"div">) {
    return (
        <div
            data-slot="sidebar-footer"
            data-sidebar="footer"
            className={cn("flex flex-col gap-2 p-2", className)}
            {...props}
        />
    );
}

function SidebarSeparator({ className, ...props }: React.ComponentProps<typeof Separator>) {
    return (
        <Separator
            data-slot="sidebar-separator"
            data-sidebar="separator"
            className={cn("bg-sidebar-border mx-2 data-horizontal:w-auto", className)}
            {...props}
        />
    );
}

function SidebarContent({ className, ...props }: React.ComponentProps<"div">) {
    return (
        <div
            data-slot="sidebar-content"
            data-sidebar="content"
            className={cn("flex min-h-0 flex-1 [scrollbar-width:none] flex-col gap-0 overflow-auto", className)}
            {...props}
        />
    );
}

function SidebarGroup({ className, ...props }: React.ComponentProps<"div">) {
    return (
        <div
            data-slot="sidebar-group"
            data-sidebar="group"
            className={cn("relative flex w-full min-w-0 flex-col p-2", className)}
            {...props}
        />
    );
}

function SidebarGroupLabel({
    className,
    render,
    ...props
}: useRender.ComponentProps<"div"> & React.ComponentProps<"div">) {
    return useRender({
        defaultTagName: "div",
        props: mergeProps<"div">(
            {
                className: cn(
                    "text-sidebar-foreground/60 ring-sidebar-ring rounded-app-sm text-app-caption flex h-8 shrink-0 items-center px-2 font-medium outline-hidden focus-visible:ring-2 [&>svg]:size-4 [&>svg]:shrink-0",
                    className
                ),
            },
            props
        ),
        render,
        state: {
            slot: "sidebar-group-label",
            sidebar: "group-label",
        },
    });
}

function SidebarGroupAction({
    className,
    render,
    ...props
}: useRender.ComponentProps<"button"> & React.ComponentProps<"button">) {
    return useRender({
        defaultTagName: "button",
        props: mergeProps<"button">(
            {
                className: cn(
                    "text-sidebar-foreground/65 ring-sidebar-ring hover:bg-sidebar-accent hover:text-sidebar-foreground rounded-app-sm absolute top-3.5 right-3 flex aspect-square w-5 items-center justify-center p-0 outline-hidden transition-colors group-data-[collapsible=icon]:hidden after:absolute after:-inset-2 focus-visible:ring-2 [&>svg]:size-4 [&>svg]:shrink-0",
                    className
                ),
            },
            props
        ),
        render,
        state: {
            slot: "sidebar-group-action",
            sidebar: "group-action",
        },
    });
}

function SidebarGroupContent({ className, ...props }: React.ComponentProps<"div">) {
    return (
        <div
            data-slot="sidebar-group-content"
            data-sidebar="group-content"
            className={cn("text-app-label w-full", className)}
            {...props}
        />
    );
}

function SidebarMenu({ className, ...props }: React.ComponentProps<"ul">) {
    return (
        <ul
            data-slot="sidebar-menu"
            data-sidebar="menu"
            className={cn("flex w-full min-w-0 flex-col gap-0", className)}
            {...props}
        />
    );
}

function SidebarMenuItem({ className, ...props }: React.ComponentProps<"li">) {
    return (
        <li
            data-slot="sidebar-menu-item"
            data-sidebar="menu-item"
            className={cn("group/menu-item relative", className)}
            {...props}
        />
    );
}

const sidebarMenuButtonVariants = cva(
    "peer/menu-button group/menu-button ring-sidebar-ring hover:bg-sidebar-accent hover:text-sidebar-accent-foreground active:bg-sidebar-accent active:text-sidebar-accent-foreground data-open:hover:bg-sidebar-accent data-open:hover:text-sidebar-accent-foreground data-active:text-sidebar-accent-foreground data-active:[&>svg]:text-sidebar-primary rounded-app-sm text-app-body flex w-full items-center gap-2.5 overflow-hidden px-3 py-2 text-left outline-hidden transition-colors focus-visible:ring-2 disabled:pointer-events-none disabled:opacity-50 aria-disabled:pointer-events-none aria-disabled:opacity-50 data-active:font-medium [&_svg]:size-5 [&_svg]:shrink-0 [&>span:last-child]:truncate",
    {
        variants: {
            variant: {
                default: "hover:bg-sidebar-accent hover:text-sidebar-accent-foreground",
                outline:
                    "hover:bg-sidebar-accent hover:text-sidebar-accent-foreground bg-transparent shadow-[0_0_0_1px_var(--color-sidebar-border)] hover:shadow-[0_0_0_1px_var(--color-sidebar-accent)]",
            },
            size: {
                default: "text-app-body h-9.5",
                sm: "text-app-caption h-7",
                lg: "text-app-body h-12 group-data-[collapsible=icon]:p-0!",
            },
        },
        defaultVariants: {
            variant: "default",
            size: "default",
        },
    }
);

function SidebarMenuButton({
    render,
    isActive = false,
    variant = "default",
    size = "default",
    tooltip,
    className,
    ...props
}: useRender.ComponentProps<"button"> &
    React.ComponentProps<"button"> & {
        isActive?: boolean;
        tooltip?: string;
    } & VariantProps<typeof sidebarMenuButtonVariants>) {
    const { isMobile, state } = useSidebar();
    const comp = useRender({
        defaultTagName: "button",
        props: mergeProps<"button">(
            {
                className: cn(sidebarMenuButtonVariants({ variant, size }), className),
            },
            props
        ),
        render: tooltip ? <TooltipTrigger render={render} /> : render,
        state: {
            slot: "sidebar-menu-button",
            sidebar: "menu-button",
            size,
            active: isActive,
        },
    });

    if (!tooltip) {
        return comp;
    }

    return (
        // Disabled rather than unwrapped: remounting the link on a fold would drop the focus it holds.
        <Tooltip disabled={state !== "collapsed" || isMobile}>
            {comp}
            <TooltipContent side="right" align="center">
                {tooltip}
            </TooltipContent>
        </Tooltip>
    );
}

function SidebarMenuBadge({ className, ...props }: React.ComponentProps<"div">) {
    return (
        <div
            data-slot="sidebar-menu-badge"
            data-sidebar="menu-badge"
            className={cn(
                "peer-hover/menu-button:text-sidebar-accent-foreground peer-data-active/menu-button:text-sidebar-accent-foreground rounded-app-xs bg-app-tint/15 font-app-mono text-app-micro text-app-tint pointer-events-none absolute right-1.5 flex h-5 min-w-5 items-center justify-center px-1 tabular-nums select-none group-data-[collapsible=icon]:hidden peer-data-[size=default]/menu-button:top-1.5 peer-data-[size=lg]/menu-button:top-2.5 peer-data-[size=sm]/menu-button:top-1",
                className
            )}
            {...props}
        />
    );
}

export {
    Sidebar,
    SidebarContent,
    SidebarFooter,
    SidebarGroup,
    SidebarGroupAction,
    SidebarGroupContent,
    SidebarGroupLabel,
    SidebarHeader,
    SidebarInset,
    SidebarMenu,
    SidebarMenuBadge,
    SidebarMenuButton,
    SidebarMenuItem,
    SidebarProvider,
    SidebarSeparator,
    SidebarTrigger,
    useSidebar,
    useSidebarOptional,
};
