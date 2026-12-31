import { ProgressIndicator, Progress as ProgressPrimitive, ProgressTrack } from "@ui-sdk/react/progress";
import type { ComponentProps, ReactNode } from "react";

import { cn } from "@/lib/utils";
import type { Styled } from "@/lib/utils";

function Progress({
    children,
    className,
    ...props
}: Styled<ComponentProps<typeof ProgressPrimitive>> & { children?: ReactNode }) {
    return (
        <ProgressPrimitive className={cn("flex flex-wrap gap-3", className)} {...props}>
            {children}
            <ProgressTrack className="bg-muted relative flex h-1 w-full items-center overflow-x-hidden rounded-full">
                {/* Full width, slid back by the unfilled share: a new value moves the bar on the compositor. */}
                <ProgressIndicator
                    className="bg-primary h-full transition-[translate] duration-(--duration-app-dissolve) ease-(--ease-app-dissolve) not-data-indeterminate:w-full! not-data-indeterminate:-translate-x-(--progress-gap) not-data-indeterminate:rtl:translate-x-(--progress-gap)"
                    style={({ percent }) => (percent === null ? undefined : { "--progress-gap": `${100 - percent}%` })}
                />
            </ProgressTrack>
        </ProgressPrimitive>
    );
}

export { Progress };
