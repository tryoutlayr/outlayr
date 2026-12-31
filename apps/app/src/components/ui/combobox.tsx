import ArrowDown01Icon from "@hugeicons/core-free-icons/ArrowDown01Icon";
import Cancel01Icon from "@hugeicons/core-free-icons/Cancel01Icon";
import Tick02Icon from "@hugeicons/core-free-icons/Tick02Icon";
import { HugeiconsIcon } from "@hugeicons/react";
import { isComposing } from "@ui-sdk/core";
import {
    Combobox as ComboboxRoot,
    ComboboxClear as ComboboxClearPart,
    ComboboxContent as ComboboxPopup,
    ComboboxEmpty as ComboboxEmptyPart,
    ComboboxInput as ComboboxInputPart,
    ComboboxItem as ComboboxItemPart,
    ComboboxItemIndicator,
    ComboboxList as ComboboxListPart,
    ComboboxTrigger as ComboboxTriggerPart,
    createComboboxController,
} from "@ui-sdk/react/combobox";
import type { ComboboxController, ComboboxOpenChangeReason, ComboboxProps } from "@ui-sdk/react/combobox";
import { createContext, useContext, useRef, useState } from "react";
import type { ComponentProps, Dispatch, KeyboardEvent, ReactNode, SetStateAction } from "react";

import { GlassBackdrop } from "@/components/ui/glass";
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from "@/components/ui/input-group";
import { pickOnSpace, restHighlight } from "@/components/ui/list-highlight";
import { popupContainer, popupEdge } from "@/components/ui/popup-container";
import { highlightList, popupMotion } from "@/components/ui/popup-motion";
import { cn } from "@/lib/utils";

type Button = HTMLButtonElement | null;
const ComboboxButton = createContext<[Button, Dispatch<SetStateAction<Button>>] | null>(null);
const ComboboxControls = createContext<{
    close: ComboboxController["close"];
    highlight: (value: null) => void;
} | null>(null);
// The list is done with. Focus or a press that went elsewhere keeps what it took.
const DONE = new Set<ComboboxOpenChangeReason>(["close-press", "escape-key", "item-press", "trigger-press"]);
// The kit's own count is English only, and nothing was read out before it.
const silent = () => null;

/**
 * The field sits in the popup, so the kit leaves three jobs to us: hang the popup from the button, hand it focus back,
 * and let Tab move on from it, as the kit's select does. The field itself is the last thing in the page.
 */
function Combobox<Value = string, Multiple extends boolean | undefined = false>(props: ComboboxProps<Value, Multiple>) {
    const button = useState<Button>(null);
    const done = useRef(false);
    const [controller] = useState(() => props.controller ?? createComboboxController<Value, Multiple>());
    return (
        <ComboboxButton.Provider value={button}>
            <ComboboxControls.Provider value={controller}>
                <ComboboxRoot<Value, Multiple>
                    announcement={silent}
                    {...props}
                    controller={controller}
                    onOpenChange={(open, details) => {
                        // What ignoreWindowBlur does. The compiler refuses to pass it a handler that writes a ref.
                        if (details.reason === "window-blur") {
                            details.cancel();
                            return;
                        }
                        props.onOpenChange?.(open, details);
                        const closed = !open && !details.canceled;
                        done.current = closed && DONE.has(details.reason);
                        if (closed && details.reason === "focus-out" && details.event instanceof KeyboardEvent) {
                            button[0]?.focus({ preventScroll: true });
                        }
                    }}
                    onOpenChangeComplete={(open) => {
                        if (!open && done.current) {
                            button[0]?.focus();
                        }
                        props.onOpenChangeComplete?.(open);
                    }}
                />
            </ComboboxControls.Provider>
        </ComboboxButton.Provider>
    );
}

function ComboboxTrigger({
    bare = false,
    className,
    children,
    ...props
}: Omit<ComponentProps<typeof ComboboxTriggerPart>, "children" | "ref"> & {
    /** No arrow: the caller draws the whole button. */
    bare?: boolean;
    children?: ReactNode;
}) {
    const setButton = useContext(ComboboxButton)?.[1];
    return (
        <ComboboxTriggerPart
            // The kit draws a plain button, and a button's label hides the value inside it from a screen reader.
            aria-haspopup="listbox"
            // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role, jsx-a11y/role-has-required-aria-props -- the kit sets the states.
            role="combobox"
            className={cn(!bare && "[&_svg:not([class*='size-'])]:size-4", className)}
            ref={setButton}
            {...props}
        >
            {children}
            {bare ? null : (
                <HugeiconsIcon
                    icon={ArrowDown01Icon}
                    strokeWidth={2}
                    className="text-app-muted pointer-events-none size-4"
                />
            )}
        </ComboboxTriggerPart>
    );
}

function ComboboxClear(props: Omit<ComponentProps<typeof ComboboxClearPart>, "children" | "render">) {
    return (
        <ComboboxClearPart render={<InputGroupButton variant="ghost" size="icon-xs" />} {...props}>
            <HugeiconsIcon icon={Cancel01Icon} strokeWidth={2} className="pointer-events-none" />
        </ComboboxClearPart>
    );
}

function ComboboxInput({
    className,
    children,
    disabled = false,
    showTrigger = true,
    showClear = false,
    ...props
}: Omit<ComponentProps<typeof ComboboxInputPart>, "children" | "className" | "render"> & {
    children?: ReactNode;
    className?: string;
    showTrigger?: boolean;
    showClear?: boolean;
}) {
    const controls = useContext(ComboboxControls);
    const keyDown = (event: KeyboardEvent<HTMLInputElement>) => {
        pickOnSpace(event);
        // The kit leaves the list open on an Enter that has nothing to pick.
        const picks = event.currentTarget.getAttribute("aria-activedescendant");
        if (event.key === "Enter" && !picks && !isComposing(event.nativeEvent)) {
            event.preventDefault();
            controls?.close({ event: event.nativeEvent, reason: "close-press" });
        }
    };
    return (
        <InputGroup className={cn("w-auto", className)}>
            <ComboboxInputPart onKeyDown={keyDown} render={<InputGroupInput disabled={disabled} />} {...props} />
            <InputGroupAddon align="inline-end">
                {showTrigger && (
                    <InputGroupButton
                        size="icon-xs"
                        variant="ghost"
                        render={<ComboboxTrigger />}
                        data-slot="input-group-button"
                        className="group-has-data-[slot=combobox-clear]/input-group:hidden data-pressed:bg-transparent"
                        disabled={disabled}
                    />
                )}
                {showClear && <ComboboxClear disabled={disabled} />}
            </InputGroupAddon>
            {children}
        </InputGroup>
    );
}

function ComboboxContent({
    anchor,
    className,
    sideOffset = 6,
    children,
    ...props
}: Omit<ComponentProps<typeof ComboboxPopup>, "children"> & { children?: ReactNode }) {
    const button = useContext(ComboboxButton)?.[0];
    return (
        <ComboboxPopup
            ref={popupMotion}
            anchor={anchor ?? button}
            className={cn(
                "app-shell ph-no-capture bg-app-float text-app-ink border-app-strong rounded-app-lg text-app-body *:data-[slot=input-group]:border-app-rule *:data-[slot=input-group]:bg-app-input max-h-(--room-height) w-(--anchor-width) max-w-(--room-width) min-w-[calc(var(--anchor-width)+1.75rem)] origin-(--transform-origin) overflow-hidden border shadow-(--shadow-app-popover) outline-hidden transition-none *:data-[slot=input-group]:m-1 *:data-[slot=input-group]:mb-0 *:data-[slot=input-group]:shadow-none",
                className
            )}
            collisionPadding={popupEdge}
            container={popupContainer}
            sideOffset={sideOffset}
            {...props}
        >
            <GlassBackdrop />
            {children}
        </ComboboxPopup>
    );
}

function ComboboxList({ className, ...props }: ComponentProps<typeof ComboboxListPart>) {
    const controls = useContext(ComboboxControls);
    return (
        <ComboboxListPart
            ref={highlightList}
            onPointerLeave={(event) => restHighlight(event, () => controls?.highlight(null))}
            className={cn(
                "max-h-[min(18rem,var(--room-height))] min-h-0 scroll-py-1 [scrollbar-width:none] overflow-y-auto overscroll-contain has-[[data-slot=combobox-item]:not([hidden])]:p-1",
                className
            )}
            {...props}
        />
    );
}

function ComboboxItem<Value = string>({
    className,
    children,
    ...props
}: Omit<ComponentProps<typeof ComboboxItemPart<Value>>, "children"> & { children?: ReactNode }) {
    return (
        <ComboboxItemPart
            className={cn(
                "text-app-body data-highlighted:bg-app-highlight data-highlighted:text-app-ink rounded-app-sm relative flex w-full cursor-default items-center gap-2 py-1 pr-8 pl-1.5 text-left outline-hidden select-none data-disabled:pointer-events-none data-disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
                className
            )}
            {...props}
        >
            {children}
            <ComboboxItemIndicator className="text-app-tint pointer-events-none absolute right-2 flex size-4 items-center justify-center">
                <HugeiconsIcon icon={Tick02Icon} strokeWidth={2} className="pointer-events-none" />
            </ComboboxItemIndicator>
        </ComboboxItemPart>
    );
}

function ComboboxEmpty({ className, ...props }: ComponentProps<typeof ComboboxEmptyPart>) {
    return (
        <ComboboxEmptyPart
            className={cn(
                "text-app-body text-app-muted hidden w-full justify-center py-2 text-center data-empty:flex",
                className
            )}
            {...props}
        />
    );
}

/** The kit's input alone, for a field a screen frames itself. */
export { ComboboxInput as ComboboxSearch } from "@ui-sdk/react/combobox";
export {
    Combobox,
    ComboboxClear,
    ComboboxContent,
    ComboboxEmpty,
    ComboboxInput,
    ComboboxItem,
    ComboboxList,
    ComboboxTrigger,
};
