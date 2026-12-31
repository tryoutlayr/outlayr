/**
 * The kit's drag keeps following the first finger after a second one lands, so pinching to zoom would move the
 * sheet or close it. A cancelled touch makes it let go. The second finger may land outside the sheet.
 */
if (typeof document !== "undefined") {
    document.addEventListener(
        "touchstart",
        ({ touches }) => {
            const held = touches[0]?.target;
            if (touches.length > 1 && held instanceof Element && held.closest("[data-slot=drawer-content]")) {
                held.dispatchEvent(new TouchEvent("touchcancel", { bubbles: true, changedTouches: [...touches] }));
            }
        },
        { passive: true }
    );
}
