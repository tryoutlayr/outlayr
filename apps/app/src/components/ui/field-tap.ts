/** How far a finger may drift and still tap, in CSS pixels. */
const SLOP = 10;
/** A popup of ours. A sheet's own layer is a popover too, and the kit handles the fields in it. */
const POPUP = ".app-shell[popover]";

const isIOS = () =>
    /iP(?:hone|ad|od)/u.test(navigator.platform) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);

const isField = (target: EventTarget | null): target is HTMLInputElement | HTMLTextAreaElement =>
    target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement;

const scrolls = (from: Element, popup: Element) => {
    for (let each: Element | null = from; each && popup.contains(each); each = each.parentElement) {
        if (each.scrollHeight > each.clientHeight && /auto|scroll/u.test(getComputedStyle(each).overflowY)) {
            return true;
        }
    }
    return false;
};

/** With the keyboard up iOS lets any swipe move the page, and then a popup is placed as if the keyboard were gone. */
const holdPage = (event: TouchEvent) => {
    const from = event.target;
    const popup = from instanceof Element ? from.closest(POPUP) : null;
    if (popup && from instanceof Element && event.touches.length === 1 && event.cancelable && !scrolls(from, popup)) {
        event.preventDefault();
    }
};

/**
 * iOS scrolls the page to centre a field it brings the keyboard up for, and then misplaces what is fixed to the
 * screen. In a sheet the kit focuses the field itself instead, but a popup over the sheet is outside it, and the
 * click a list opens on is lost with the touch. So a popup's fields are focused the same way, and both get the click.
 */
if (typeof document !== "undefined" && isIOS()) {
    let start: { active: Element | null; x: number; y: number } | null = null;
    document.addEventListener(
        "touchstart",
        ({ touches }) => {
            const [touch] = touches;
            start =
                touch && touches.length === 1
                    ? { active: document.activeElement, x: touch.clientX, y: touch.clientY }
                    : null;
        },
        { capture: true, passive: true }
    );
    // Bubbling, so the kit's own handler, which captures, has run.
    document.addEventListener(
        "touchend",
        (event) => {
            const from = start;
            start = null;
            const field = event.target;
            const [touch] = event.changedTouches;
            if (!from || !touch || !isField(field)) {
                return;
            }
            if (Math.hypot(touch.clientX - from.x, touch.clientY - from.y) > SLOP) {
                return;
            }
            if (event.defaultPrevented) {
                // Only the kit focuses a field on the way.
                if (from.active === field || document.activeElement !== field) {
                    return;
                }
            } else {
                const typing = Object.hasOwn(document.documentElement.dataset, "keyboard");
                if (!event.cancelable || !field.closest(POPUP) || (from.active === field && typing)) {
                    return;
                }
                event.preventDefault();
                // One that has focus without the keyboard only gets it by taking focus again.
                if (from.active === field) {
                    field.blur();
                }
                field.focus({ preventScroll: true });
            }
            field.dispatchEvent(
                new MouseEvent("click", {
                    bubbles: true,
                    cancelable: true,
                    clientX: touch.clientX,
                    clientY: touch.clientY,
                    composed: true,
                    detail: 1,
                    view: window,
                })
            );
        },
        { passive: false }
    );
    // It makes every swipe wait for the handler, so it is there only while something is typed in.
    document.addEventListener("focusin", ({ target }) => {
        if (isField(target)) {
            document.addEventListener("touchmove", holdPage, { passive: false });
        }
    });
    document.addEventListener("focusout", () => document.removeEventListener("touchmove", holdPage));
}
