import { useLayoutMirror } from "@outlayr/shared/lifecycle";
import {
    SegmentedControl as SegmentedControlPrimitive,
    SegmentedControlItem as SegmentedControlItemPrimitive,
} from "@ui-sdk/react/segmented-control";
import { useRef, useState } from "react";
import type { ComponentProps, ReactNode } from "react";

import { GlassLens } from "@/components/ui/glass";
import { observeSelection } from "@/lib/selection";
import type { Selection } from "@/lib/selection";
import { cn } from "@/lib/utils";
import type { Styled } from "@/lib/utils";

const TRACK =
    "app-track rounded-app-md relative isolate inline-grid max-w-full min-w-0 [scrollbar-width:none] auto-cols-fr grid-flow-col items-stretch p-[3px] data-horizontal:not-data-fits:overflow-x-auto data-vertical:grid-flow-row data-vertical:auto-rows-fr";

/** The pill behind the chosen option of a track, wherever the choice comes from. */
function useLens<Track extends HTMLElement>(className?: string) {
    const track = useRef<Track>(null);
    const [box, setBox] = useState<Selection | null>(null);
    useLayoutMirror([], () => {
        if (track.current) {
            return observeSelection(track.current, setBox);
        }
    });
    const lens = box ? (
        <GlassLens {...box} animated kind="selection" className={cn("rounded-app-sm", className)} />
    ) : null;
    return { lens, track };
}

function SegmentedControl<Value extends string>({
    activation = "arrows",
    children,
    className,
    lensClassName,
    onKeyDownCapture,
    onValueChange,
    ...props
}: Styled<ComponentProps<typeof SegmentedControlPrimitive<Value>>> & {
    /** With "press", arrows only move focus: for a choice that swaps a form or writes the address. */
    activation?: "arrows" | "press";
    children?: ReactNode;
    lensClassName?: string;
}) {
    const { lens, track } = useLens<HTMLDivElement>(lensClassName);
    const press = activation === "press";
    return (
        <SegmentedControlPrimitive
            ref={track}
            className={cn(TRACK, className)}
            onKeyDownCapture={(event) => {
                onKeyDownCapture?.(event);
                // The kit submits the form on Enter. Here the focused option may not be the chosen one yet.
                if (press && event.key === "Enter" && event.target instanceof HTMLButtonElement) {
                    event.preventDefault();
                    event.stopPropagation();
                    event.target.click();
                }
            }}
            onValueChange={(value, details) => {
                if (press && details.reason === "list-navigation") {
                    details.cancel();
                    return;
                }
                onValueChange?.(value, details);
            }}
            {...props}
        >
            {lens}
            {children}
        </SegmentedControlPrimitive>
    );
}

/** The same track for places a link leads to: options keep their address, `aria-current` marks the chosen one. */
function SegmentedLinks({ children, className, ...props }: ComponentProps<"nav">) {
    const { lens, track } = useLens<HTMLElement>();
    return (
        <nav ref={track} className={cn(TRACK, className)} data-orientation="horizontal" {...props}>
            {lens}
            {children}
        </nav>
    );
}

// The server cannot measure, so until the pill mounts the chosen option wears its exact resting look, `app-pill-rest`.
const segmentedLinkClass =
    "app-pill-rest text-app-ink rounded-app-sm text-app-label inline-flex min-h-7 items-center justify-center px-2.5 font-medium whitespace-nowrap transition-[background-color,color,box-shadow] duration-(--duration-app-press) ease-(--ease-app-dissolve) focus-visible:-outline-offset-2";

function SegmentedControlItem({ className, ...props }: Styled<ComponentProps<typeof SegmentedControlItemPrimitive>>) {
    return (
        <SegmentedControlItemPrimitive
            className={cn(
                "text-app-ink rounded-app-sm text-app-label inline-flex min-h-7 min-w-0 cursor-pointer items-center justify-center border-0 bg-transparent px-2.5 font-medium wrap-anywhere whitespace-normal transition-[background-color,color,box-shadow] duration-(--duration-app-press) ease-(--ease-app-dissolve) focus-visible:-outline-offset-2 data-disabled:pointer-events-none data-disabled:opacity-50",
                // The server cannot measure, so until the pill mounts the checked option wears its exact resting look.
                "app-pill-rest",
                className
            )}
            {...props}
        />
    );
}

export { SegmentedControl, SegmentedControlItem, segmentedLinkClass, SegmentedLinks };
