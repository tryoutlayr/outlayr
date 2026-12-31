import "./field-tap";

/**
 * UI SDK popups render where they are written. Ours go to the body, as the portals before them did, so an open
 * popup is never a sibling that a `last:` or `divide-y` rule counts, and a dialog's form never nests in another.
 */
export const popupContainer = typeof document === "undefined" ? undefined : document.body;

/**
 * How close a popup may come to the window's edge. The kit's own 8 would also shrink the room a popup is given, so
 * every popup passes this as `collisionPadding`.
 */
export const popupEdge = 5;

/**
 * Menus and lists stayed open while the window was away, and the kit closes them. This refuses that one close and
 * keeps it from the caller, whose own state would close the popup anyway.
 */
export function ignoreWindowBlur<Details extends { reason: string; cancel: () => void }>(
    onOpenChange?: (open: boolean, details: Details) => void
) {
    return (open: boolean, details: Details) => {
        if (details.reason === "window-blur") {
            details.cancel();
            return;
        }
        onOpenChange?.(open, details);
    };
}
