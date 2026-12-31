import {
    Meter as MeterPart,
    MeterIndicator as MeterIndicatorPart,
    MeterTrack as MeterTrackPart,
} from "@ui-sdk/react/meter";
import type { ComponentProps } from "react";

import { cn } from "@/lib/utils";

/** A kit part's props with the class as text: ours merges with a class, not with a function of the state. */
type Classed<Props> = Omit<Props, "className"> & { className?: string };

/** A reading within a known range, like a count against a cap. Name it with `MeterLabel` or `aria-label`. */
function Meter({ className, ...props }: Classed<ComponentProps<typeof MeterPart>>) {
    return <MeterPart className={cn("flex w-full flex-col gap-2", className)} {...props} />;
}

function MeterTrack({ className, ...props }: Classed<ComponentProps<typeof MeterTrackPart>>) {
    return <MeterTrackPart className={cn("bg-muted h-2 w-full overflow-hidden rounded-full", className)} {...props} />;
}

function MeterIndicator({ className, ...props }: Classed<ComponentProps<typeof MeterIndicatorPart>>) {
    return <MeterIndicatorPart className={cn("bg-foreground h-full rounded-full", className)} {...props} />;
}

export { MeterLabel, MeterValue } from "@ui-sdk/react/meter";
export { Meter, MeterIndicator, MeterTrack };
