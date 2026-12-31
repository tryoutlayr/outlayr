import { useHydrated } from "@tanstack/react-router";
import { Tooltip as TooltipRoot, TooltipArrow, TooltipContent as TooltipPopup } from "@ui-sdk/react/tooltip";
import type * as React from "react";

import { cn } from "@/lib/utils";

import { popupContainer, popupEdge } from "./popup-container";
import { POPUP_MOTION, glideFromNeighbour } from "./popup-motion";

/** Ours open at once. The kit has no provider to say so for all of them, so each root does. */
function Tooltip({ delay = 0, ...props }: React.ComponentProps<typeof TooltipRoot>) {
    return <TooltipRoot delay={delay} {...props} />;
}

function TooltipContent({
    className,
    children,
    ...props
}: Omit<React.ComponentProps<typeof TooltipPopup>, "children"> & { children?: React.ReactNode }) {
    // The kit keeps a closed tooltip in the page, so the server writes it in place. React would adopt that element
    // for a portal and later look for it in the body, so the move waits until the page has hydrated.
    const hydrated = useHydrated();
    return (
        <TooltipPopup
            ref={glideFromNeighbour}
            arrowPadding={5}
            collisionPadding={popupEdge}
            container={hydrated ? popupContainer : undefined}
            className={cn(
                "app-shell app-glass app-glass-tip ph-no-capture text-app-caption inline-flex w-fit max-w-xs items-center gap-1.5 px-2 py-1.5 text-white!",
                POPUP_MOTION,
                className
            )}
            {...props}
        >
            {children}
            <TooltipArrow className="size-2.5 translate-y-[calc(-50%-2px)] rotate-45 rounded-[2px] bg-(--glass-tip) data-[side=bottom]:top-1 data-[side=left]:top-1/2! data-[side=left]:-right-1 data-[side=left]:-translate-y-1/2 data-[side=right]:top-1/2! data-[side=right]:-left-1 data-[side=right]:-translate-y-1/2 data-[side=top]:-bottom-2.5" />
        </TooltipPopup>
    );
}

export { TooltipTrigger } from "@ui-sdk/react/tooltip";
export { Tooltip, TooltipContent };
