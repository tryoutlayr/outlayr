import { isIOS } from "./ios";

/** How far a finger may drift and still tap, in CSS pixels. */
const SLOP = 10;
/** A popup of ours. A sheet's own layer is a popover too, and the kit handles the fields in it. */
const POPUP = ".app-shell[popover]";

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

/** The touch that is down, while it can still be a tap: what had focus before it, and whether its click is lost. */
let start: { active: Element | null; held: boolean; x: number; y: number } | null = null;

/** With the keyboard up iOS lets any swipe move the page, and then a popup is placed as if the keyboard were gone. */
const holdPage = (event: TouchEvent) => {
    const from = event.target;
    // A field that leaves the page while it has focus does not say so.
    if (!isField(document.activeElement)) {
        document.removeEventListener("touchmove", holdPage);
        return;
    }
    // There a finger moves the caret and the selection.
    if (from === document.activeElement) {
        return;
    }
    const popup = from instanceof Element ? from.closest(POPUP) : null;
    if (popup && from instanceof Element && event.touches.length === 1 && event.cancelable && !scrolls(from, popup)) {
        event.preventDefault();
        if (start) {
            start.held = true;
        }
    }
};

const FOCUS_EVENTS = ["blur", "focus", "focusin", "focusout"];
const hush = (event: Event) => event.stopImmediatePropagation();

/** Brings the keyboard up for a field that has focus without it. Nobody hears: a draft would take it for leaving. */
const refocus = (field: HTMLElement) => {
    for (const type of FOCUS_EVENTS) {
        window.addEventListener(type, hush, { capture: true });
    }
    field.blur();
    field.focus({ preventScroll: true });
    for (const type of FOCUS_EVENTS) {
        window.removeEventListener(type, hush, { capture: true });
    }
};

const click = (target: EventTarget, touch: Touch) =>
    target.dispatchEvent(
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

/**
 * iOS scrolls the page to centre a field it brings the keyboard up for, and then misplaces what is fixed to the
 * screen. In a sheet the kit focuses the field itself instead, but a popup over the sheet is outside it, and the
 * click a list opens on is lost with the touch. So a popup's fields are focused the same way, and both get the click.
 */
if (isIOS) {
    document.addEventListener(
        "touchstart",
        ({ touches }) => {
            const [touch] = touches;
            start =
                touch && touches.length === 1
                    ? { active: document.activeElement, held: false, x: touch.clientX, y: touch.clientY }
                    : null;
        },
        { capture: true, passive: true }
    );
    const forget = () => {
        start = null;
    };
    document.addEventListener("touchcancel", forget, { passive: true });
    // A swipe can end where it began.
    document.addEventListener(
        "touchmove",
        ({ touches: [touch] }) => {
            if (start && touch && Math.hypot(touch.clientX - start.x, touch.clientY - start.y) > SLOP) {
                forget();
            }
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
            if (!from || !touch || !field) {
                return;
            }
            // A field that cannot be typed in brings no keyboard up, a checkbox among them.
            if (!isField(field) || (field.matches(":read-only") && !event.defaultPrevented)) {
                // Any later and the page would already move, so a finger that drifts has its tap held too.
                if (from.held && event.cancelable && !event.defaultPrevented) {
                    event.preventDefault();
                    click(field, touch);
                }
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
                if (from.active === field) {
                    refocus(field);
                } else {
                    field.focus({ preventScroll: true });
                }
                if (document.activeElement !== field) {
                    return;
                }
            }
            click(field, touch);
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
