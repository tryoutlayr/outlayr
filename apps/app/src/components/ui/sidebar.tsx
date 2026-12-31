import { SidebarLeftIcon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { useHotkey } from "@tanstack/react-hotkeys";
import { renderElement } from "@ui-sdk/react/primitive";
import type { PartProps } from "@ui-sdk/react/primitive";
import { cva } from "class-variance-authority";
import type { VariantProps } from "class-variance-authority";
import * as React from "react";

import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { useIsMobile } from "@/hooks/use-mobile";
import { cn } from "@/lib/utils";
import type { Styled } from "@/lib/utils";

interface SidebarContextProps {
    isMobile: boolean;
    openMobile: boolean;
    setOpenMobile: (open: boolean) => void;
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

function SidebarProvider({ className, children, ...props }: React.ComponentProps<"div">) {
    const isMobile = useIsMobile();
    const [openMobile, setOpenMobile] = React.useState(false);
    // Widening the window unmounts the drawer without closing it, and it would reopen on the way back.
    if (openMobile && !isMobile) {
        setOpenMobile(false);
    }

    const toggleSidebar = () => setOpenMobile((value) => !value);

    // Works from anywhere on the page, but not from inside a field where the letter is being typed.
    useHotkey("Mod+B", toggleSidebar, {
        enabled: isMobile,
        ignoreDefaultPrevented: true,
        ignoreInputs: true,
    });

    const contextValue: SidebarContextProps = { isMobile, openMobile, setOpenMobile, toggleSidebar };

    return (
        // oxlint-disable-next-line react/jsx-no-constructed-context-values -- the compiler caches this value, and useMemo is banned here.
        <SidebarContext.Provider value={contextValue}>
            <div data-slot="sidebar-wrapper" className={cn("flex min-h-svh w-full", className)} {...props}>
                {children}
            </div>
        </SidebarContext.Provider>
    );
}

/** A phone's drawer. A desktop has these places in the bar at the top. */
function Sidebar({
    className,
    children,
    dir,
    "aria-label": ariaLabel = "Navigation",
    ...props
}: React.ComponentProps<"nav">) {
    const { openMobile, setOpenMobile } = useSidebar();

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

function SidebarTrigger({
    className,
    onClick,
    label,
    children,
    ...props
}: Omit<React.ComponentProps<typeof Button>, "children"> & {
    children?: React.ReactNode;
    label?: string;
}) {
    // Onboarding's bare shell renders page headers with no sidebar to open.
    const sidebar = useSidebarOptional();
    if (!sidebar) {
        return null;
    }
    const { openMobile, toggleSidebar } = sidebar;

    return (
        <Button
            data-sidebar="trigger"
            aria-expanded={openMobile}
            type="button"
            variant="ghost"
            size="icon-sm"
            className={cn("text-muted-foreground hover:text-app-ink", className)}
            onClick={(event, details) => {
                onClick?.(event, details);
                toggleSidebar();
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

function SidebarGroupLabel({ className, render, ...props }: Styled<PartProps<"div">>) {
    return renderElement(
        "div",
        {
            "data-sidebar": "group-label",
            "data-slot": "sidebar-group-label",
            className: cn(
                "text-sidebar-foreground/60 ring-sidebar-ring rounded-app-sm text-app-caption flex h-8 shrink-0 items-center px-2 font-medium [&>svg]:size-4 [&>svg]:shrink-0",
                className
            ),
            ...props,
        },
        render
    );
}

function SidebarGroupAction({ className, render, ...props }: Styled<PartProps<"button">>) {
    return renderElement(
        "button",
        {
            "data-sidebar": "group-action",
            "data-slot": "sidebar-group-action",
            className: cn(
                "text-sidebar-foreground/65 ring-sidebar-ring hover:bg-sidebar-accent hover:text-sidebar-foreground rounded-app-sm absolute top-3.5 right-3 flex aspect-square w-5 items-center justify-center p-0 transition-colors after:absolute after:-inset-2 [&>svg]:size-4 [&>svg]:shrink-0",
                className
            ),
            ...props,
        },
        render
    );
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
    "peer/menu-button group/menu-button ring-sidebar-ring hover:bg-sidebar-accent hover:text-sidebar-accent-foreground active:bg-sidebar-accent active:text-sidebar-accent-foreground data-open:hover:bg-sidebar-accent data-open:hover:text-sidebar-accent-foreground data-active:text-sidebar-accent-foreground data-active:[&>svg]:text-sidebar-primary rounded-app-sm text-app-body flex w-full items-center gap-2.5 overflow-hidden px-3 py-2 text-left transition-colors disabled:pointer-events-none disabled:opacity-50 aria-disabled:pointer-events-none aria-disabled:opacity-50 data-active:font-medium [&_svg]:size-5 [&_svg]:shrink-0 [&>span:last-child]:truncate",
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
                lg: "text-app-body h-12",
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
    className,
    ...props
}: Styled<PartProps<"button">> & {
    isActive?: boolean;
} & VariantProps<typeof sidebarMenuButtonVariants>) {
    return renderElement(
        "button",
        {
            "data-active": isActive ? "" : undefined,
            "data-sidebar": "menu-button",
            "data-size": size,
            "data-slot": "sidebar-menu-button",
            className: cn(sidebarMenuButtonVariants({ variant, size }), className),
            ...props,
        },
        render
    );
}

function SidebarMenuBadge({ className, ...props }: React.ComponentProps<"div">) {
    return (
        <div
            data-slot="sidebar-menu-badge"
            data-sidebar="menu-badge"
            className={cn(
                "peer-hover/menu-button:text-sidebar-accent-foreground peer-data-active/menu-button:text-sidebar-accent-foreground rounded-app-xs bg-app-tint/15 font-app-mono text-app-micro text-app-tint pointer-events-none absolute right-1.5 flex h-5 min-w-5 items-center justify-center px-1 tabular-nums select-none peer-data-[size=default]/menu-button:top-1.5 peer-data-[size=lg]/menu-button:top-2.5 peer-data-[size=sm]/menu-button:top-1",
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
