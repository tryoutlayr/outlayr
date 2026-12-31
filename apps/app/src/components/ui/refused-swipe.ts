import type { DrawerProps } from "@ui-sdk/react/drawer";

type OpenChange = NonNullable<DrawerProps["onOpenChange"]>;

/**
 * The kit brings a refused swipe back one frame later, but the browser is still flinging the sheet shut and
 * ends that fling below the screen. Undo what the fling writes; mandatory snapping finds the resting place.
 */
export function returnRefusedSwipe(onOpenChange: OpenChange | undefined): OpenChange {
    return (open, details) => {
        onOpenChange?.(open, details);
        if (open || details.reason !== "swipe" || !details.canceled) {
            return;
        }
        const sheet = [
            ...document.querySelectorAll("[data-slot=drawer-content][data-open][data-driver=scroll-snap]"),
        ].at(-1);
        const host = sheet?.parentElement;
        // The kit reads where the finger left the sheet in that next frame, so nothing moves before it.
        requestAnimationFrame(() => {
            host?.addEventListener(
                "scroll",
                () => {
                    if (host.scrollTop === 0 && sheet?.matches("[data-open]")) {
                        host.scrollTop = host.scrollHeight;
                    }
                },
                { signal: AbortSignal.timeout(500) }
            );
        });
    };
}
