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

function SegmentedControl<Value extends string>({
    children,
    className,
    ...props
}: Styled<ComponentProps<typeof SegmentedControlPrimitive<Value>>> & { children?: ReactNode }) {
    const group = useRef<HTMLDivElement>(null);
    const [box, setBox] = useState<Selection | null>(null);
    useLayoutMirror([], () => {
        if (group.current) {
            return observeSelection(group.current, setBox);
        }
    });
    return (
        <SegmentedControlPrimitive
            ref={group}
            className={cn(
                "app-track rounded-app-md relative isolate inline-grid max-w-full min-w-0 [scrollbar-width:none] auto-cols-fr grid-flow-col items-stretch p-[3px] data-horizontal:not-data-fits:overflow-x-auto data-vertical:grid-flow-row data-vertical:auto-rows-fr",
                className
            )}
            {...props}
        >
            {box ? <GlassLens {...box} animated kind="selection" className="rounded-app-sm" /> : null}
            {children}
        </SegmentedControlPrimitive>
    );
}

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

export { SegmentedControl, SegmentedControlItem };
