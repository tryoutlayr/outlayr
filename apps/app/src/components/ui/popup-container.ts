/**
 * UI SDK popups render where they are written. Ours go to the body, as the portals before them did, so an open
 * popup is never a sibling that a `last:` or `divide-y` rule counts, and a dialog's form never nests in another.
 */
export const popupContainer = typeof document === "undefined" ? undefined : document.body;
