import { Search01Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { isComposing } from "@ui-sdk/core";
import {
    Command as CommandPrimitive,
    CommandGroup as CommandGroupPrimitive,
    CommandGroupLabel as CommandGroupLabelPrimitive,
    CommandInput as CommandInputPrimitive,
    CommandItem as CommandItemPrimitive,
    CommandList as CommandListPrimitive,
} from "@ui-sdk/react/command";
import { matchRanges, matchSegments } from "@ui-sdk/react/text-match";
import { useState } from "react";
import type * as React from "react";

import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Drawer, DrawerContent, DrawerDescription, DrawerHeader, DrawerTitle } from "@/components/ui/drawer";
import { restHighlight } from "@/components/ui/list-highlight";
import { OverlayHotkeys } from "@/components/ui/overlay-hotkeys";
import { highlightList, popupMotion } from "@/components/ui/popup-motion";
import { cn } from "@/lib/utils";
import type { Styled } from "@/lib/utils";
import { useViewport } from "@/lib/viewport";

// Our lists stop at their ends. The kit's wrap unless told.
function Command({ className, loop = false, ...props }: Styled<React.ComponentProps<typeof CommandPrimitive>>) {
    return (
        <CommandPrimitive
            className={cn("text-app-ink rounded-app-2xl flex size-full flex-col overflow-hidden p-0", className)}
            loop={loop}
            {...props}
        />
    );
}

function CommandDialog({
    title = "Command Palette",
    description = "Search for a command to run...",
    children,
    className,
    finalFocus,
    initialFocus,
    onOpenChange,
    open,
    sheet = false,
    showCloseButton = false,
}: {
    title?: string;
    description?: string;
    className?: string;
    finalFocus?: React.ComponentProps<typeof DialogContent>["finalFocus"];
    initialFocus?: React.ComponentProps<typeof DialogContent>["initialFocus"];
    onOpenChange: (open: boolean) => void;
    open: boolean;
    /** On a phone it is a sheet on the bottom edge, above the keyboard. */
    sheet?: boolean;
    showCloseButton?: boolean;
    children: React.ReactNode;
}) {
    const narrow = useViewport({ below: 40 });
    const [phone, setPhone] = useState(narrow);
    // Settled at each opening: a phone turned on its side would start over, and lose what was typed.
    if (!open && phone !== narrow) {
        setPhone(narrow);
    }
    if (sheet && phone) {
        return (
            <Drawer onOpenChange={onOpenChange} open={open} showSwipeHandle>
                <DrawerContent
                    // Clipped while it changes height, or the scroll to a list's active row would also move the sheet.
                    className="ph-no-capture pb-[env(safe-area-inset-bottom)] in-data-keyboard:pb-0 data-resizing:overflow-clip!"
                    finalFocus={finalFocus}
                    initialFocus={initialFocus}
                    ref={popupMotion}
                >
                    <DrawerHeader className="sr-only">
                        <DrawerTitle>{title}</DrawerTitle>
                        <DrawerDescription>{description}</DrawerDescription>
                    </DrawerHeader>
                    <OverlayHotkeys>{children}</OverlayHotkeys>
                </DrawerContent>
            </Drawer>
        );
    }
    return (
        <Dialog onOpenChange={onOpenChange} open={open}>
            <DialogContent
                className={cn(
                    "app-glass-command top-[8.5rem] block w-[min(36.25rem,calc(100vw-1rem))] max-w-[calc(100vw-1rem)] translate-y-0 gap-0 overflow-hidden p-0 data-ending-style:scale-97 data-starting-style:scale-97 sm:max-w-[36.25rem]",
                    className
                )}
                finalFocus={finalFocus}
                initialFocus={initialFocus}
                showCloseButton={showCloseButton}
            >
                <DialogHeader className="sr-only">
                    <DialogTitle>{title}</DialogTitle>
                    <DialogDescription>{description}</DialogDescription>
                </DialogHeader>
                {children}
            </DialogContent>
        </Dialog>
    );
}

function CommandInput({
    className,
    children,
    onEscape,
    onKeyDown,
    ...props
}: Omit<Styled<React.ComponentProps<typeof CommandInputPrimitive>>, "children"> & {
    children?: React.ReactNode;
    /** Takes Escape from the kit, which empties the field before it lets the popup around the list close. */
    onEscape?: () => void;
}) {
    return (
        <div
            data-slot="command-input-wrapper"
            className="border-app-rule flex h-14 shrink-0 items-center gap-2.5 border-b px-4"
        >
            <HugeiconsIcon className="text-muted-foreground size-4.5 shrink-0" icon={Search01Icon} strokeWidth={1.6} />
            <CommandInputPrimitive
                // On a phone the first letter is a capital (a quick expense's name) and nothing is corrected.
                autoCapitalize="sentences"
                autoCorrect="off"
                className={cn(
                    "placeholder:text-muted-foreground text-app-title caret-app-tint h-full w-full flex-1 bg-transparent outline-hidden disabled:cursor-not-allowed disabled:opacity-50",
                    className
                )}
                onKeyDown={(event) => {
                    // A key that settles a composition is the input method's, not ours.
                    if (isComposing(event)) {
                        return;
                    }
                    onKeyDown?.(event);
                    if (event.key === "Escape" && onEscape && !event.defaultPrevented) {
                        event.preventDefault();
                        onEscape();
                    }
                }}
                {...props}
            />
            {children}
        </div>
    );
}

function holdFocus(field: HTMLInputElement | null) {
    field?.focus({ preventScroll: true });
}

// A list with no search has no caret for Home and End to move. They go to its first and last row, as in a menu,
// through the keys the kit has for that: Meta+arrows.
function edgeKeys(event: React.KeyboardEvent<HTMLInputElement>) {
    if (event.key !== "Home" && event.key !== "End") {
        return;
    }
    event.preventDefault();
    event.currentTarget.dispatchEvent(
        new KeyboardEvent("keydown", {
            bubbles: true,
            cancelable: true,
            key: event.key === "Home" ? "ArrowUp" : "ArrowDown",
            metaKey: true,
        })
    );
}

/** For a list with no search. The kit reads its keys from the field, so a hidden one holds the focus. */
function CommandKeys(props: { "aria-label": string }) {
    return (
        <CommandInputPrimitive
            className="sr-only"
            inputMode="none"
            onKeyDown={edgeKeys}
            readOnly
            ref={holdFocus}
            {...props}
        />
    );
}

const ROW = '[data-slot="command-item"]';

/**
 * The travelling mark, and two things the kit's command leaves out: a group's heading comes into view with its first
 * row, and the list stays put when the pointer highlights a row its edge cuts.
 */
function trackList(list: HTMLDivElement | null) {
    if (!list) {
        return;
    }
    const stopMark = highlightList(list);
    const events = new AbortController();
    // The row under the pointer and where the list was then. A key or typed text hands the list back to the keyboard.
    let aimed: { row: Element | null; top: number } | null = null;
    const aim = (event: PointerEvent) => {
        // One of ours, from restHighlight: the list goes to that row, as it does for the keyboard.
        if (!event.isTrusted) {
            aimed = null;
            return;
        }
        aimed = { row: event.target instanceof Element ? event.target.closest(ROW) : null, top: list.scrollTop };
    };
    const typed = () => {
        aimed = null;
    };
    const stay = () => {
        if (aimed?.row && aimed.row === list.querySelector(`${ROW}[data-highlighted]`)) {
            list.scrollTop = aimed.top;
        }
    };
    const options = { capture: true, signal: events.signal };
    // Captured, so the list's place is read before the kit's handler on the row moves it.
    list.addEventListener("pointermove", aim, options);
    list.addEventListener("pointerdown", aim, options);
    // A wheel or a finger moves the list under a pointer that stays where it is.
    const scrolled = () => {
        if (aimed) {
            aimed.top = list.scrollTop;
        }
    };
    list.addEventListener("scroll", scrolled, { passive: true, signal: events.signal });
    const root = list.closest('[data-slot="command"]');
    root?.addEventListener("keydown", typed, options);
    root?.addEventListener("input", typed, options);
    const rows = new MutationObserver(() => {
        if (aimed) {
            // The kit's menus leave such a row where it is. Its command scrolls to it, at once or a frame on.
            stay();
            requestAnimationFrame(stay);
            return;
        }
        const row = list.querySelector(`${ROW}[data-highlighted]`);
        // The kit scrolls the list alone. On a short window the dialog around it scrolls too.
        row?.scrollIntoView({ block: "nearest" });
        const group = row?.closest('[data-slot="command-group"]');
        if (group?.querySelector(ROW) === row) {
            group.querySelector('[data-slot="command-group-label"]')?.scrollIntoView({ block: "nearest" });
        }
    });
    rows.observe(list, { attributeFilter: ["data-highlighted"], subtree: true });
    return () => {
        events.abort();
        rows.disconnect();
        stopMark?.();
    };
}

function CommandList({ className, ...props }: Styled<React.ComponentProps<typeof CommandListPrimitive>>) {
    return (
        <CommandListPrimitive
            onPointerLeave={(event) => restHighlight(event)}
            ref={trackList}
            className={cn(
                "max-h-[min(26rem,60dvh)] scroll-py-1 [scrollbar-width:none] overflow-x-hidden overflow-y-auto p-2 outline-none",
                className
            )}
            {...props}
        />
    );
}

function CommandGroup({ className, ...props }: Styled<React.ComponentProps<typeof CommandGroupPrimitive>>) {
    return <CommandGroupPrimitive className={cn("text-foreground overflow-hidden [&+&]:mt-2", className)} {...props} />;
}

function CommandGroupLabel({ className, ...props }: Styled<React.ComponentProps<typeof CommandGroupLabelPrimitive>>) {
    return (
        <CommandGroupLabelPrimitive
            className={cn("text-app-ink text-app-caption px-2 pt-2 pb-1 font-medium", className)}
            {...props}
        />
    );
}

function CommandItem({ className, ...props }: Styled<React.ComponentProps<typeof CommandItemPrimitive>>) {
    return (
        <CommandItemPrimitive
            className={cn(
                "group/command-item data-highlighted:text-app-ink rounded-app-sm text-app-body relative flex min-h-8.5 cursor-default items-center gap-2.5 px-2 py-1 outline-hidden select-none data-disabled:pointer-events-none data-disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
                className
            )}
            {...props}
        />
    );
}

/** A hint we write ourselves, like `↵`. The kit's own part formats a real shortcut for the platform. */
function CommandShortcut({ className, ...props }: React.ComponentProps<"span">) {
    return (
        <span
            data-slot="command-shortcut"
            className={cn(
                "text-muted-foreground group-data-highlighted/command-item:text-app-ink font-app-mono text-app-caption ms-auto tabular-nums",
                className
            )}
            {...props}
        />
    );
}

/** A row's text with the part the search matched underlined: the first place it appears, case and accents aside. */
function CommandMark({ query, text }: { query: string; text: string }) {
    const parts = matchSegments(text, matchRanges(text, query, "contains"));
    return (
        <>
            {parts.map((part, index) =>
                part.match ? (
                    <mark
                        className="decoration-app-tint bg-transparent text-inherit underline decoration-2 underline-offset-3"
                        key={index}
                    >
                        {part.text}
                    </mark>
                ) : (
                    part.text
                )
            )}
        </>
    );
}

/** Whether a row's text has what was typed, by the rule its mark is drawn with. */
const matchesCommand = (text: string, query: string) =>
    query.trim() === "" || matchRanges(text, query.trim(), "contains").length > 0;

export { CommandEmpty, CommandStatus } from "@ui-sdk/react/command";
export {
    Command,
    CommandDialog,
    CommandGroup,
    CommandGroupLabel,
    CommandInput,
    CommandItem,
    CommandKeys,
    CommandList,
    CommandMark,
    CommandShortcut,
    matchesCommand,
};
