import { Separator as SeparatorPrimitive } from "@ui-sdk/react/separator";
import type { ComponentProps } from "react";

import { cn } from "@/lib/utils";
import type { Styled } from "@/lib/utils";

function Separator({ className, ...props }: Styled<ComponentProps<typeof SeparatorPrimitive>>) {
    return (
        <SeparatorPrimitive
            className={cn(
                "bg-border shrink-0 data-horizontal:h-px data-horizontal:w-full data-vertical:w-px data-vertical:self-stretch",
                className
            )}
            {...props}
        />
    );
}

export { Separator };
