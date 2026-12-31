/** Windows' default double-click time: a second press sooner than this is part of the same gesture. */
const DOUBLE_PRESS_MS = 500;

const SURFACE = '[role="dialog"], [role="alertdialog"]';
const CONTROL = 'button, a[href], input[type="submit"], [role="button"], [role="menuitem"]';
/** Every overlay is its own element in the top layer, or a Base UI portal until that kit is gone. */
const LAYER = "[popover], [data-base-ui-portal]";
/** What catches a press beside a dialog: its backdrop, or the viewport some dialogs sit in. */
const SCRIM = '[popover][role="presentation"], [popover][data-slot$="-viewport"]';
/** How far a double click's second press may drift from the first, in CSS pixels. */
const SLOP = 8;

interface Layer<L> {
    contains: (other: L | null) => boolean;
}

interface Press<L> extends Pick<MouseEvent, "clientX" | "clientY" | "timeStamp"> {
    /** The overlay the press lands in, or null for the page. */
    layer: L | null;
}

interface Pressed<L> {
    at: number;
    layer: L | null;
    rect: Pick<DOMRect, "bottom" | "left" | "right" | "top">;
    surface: Pick<HTMLElement, "dataset" | "isConnected"> | null;
}

let pressed: Pressed<Element> | null = null;
let eating = false;

const closed = ({ surface }: Pressed<unknown>) =>
    surface !== null &&
    (!surface.isConnected || Object.hasOwn(surface.dataset, "closed") || Object.hasOwn(surface.dataset, "endingStyle"));

// A layer that is not the control's own or one it sits in was opened by the first press.
const opened = <L extends Layer<L>>({ layer }: Pressed<L>, press: Press<L>) =>
    press.layer !== null && press.layer !== layer && !press.layer.contains(layer);

const within = ({ rect }: Pressed<unknown>, event: Press<unknown>) =>
    event.clientX >= rect.left &&
    event.clientX <= rect.right &&
    event.clientY >= rect.top &&
    event.clientY <= rect.bottom;

/** Whether a press is the second half of a double press that closed its dialog or opened one over it. */
export function isEcho<L extends Layer<L>>(last: Pressed<L> | null, press: Press<L>) {
    return (
        last !== null &&
        press.timeStamp - last.at <= DOUBLE_PRESS_MS &&
        within(last, press) &&
        (closed(last) || opened(last, press))
    );
}

const layerOf = (target: EventTarget | null) => (target instanceof Element ? target.closest(LAYER) : null);

const swallow = (event: Event) => {
    event.preventDefault();
    event.stopImmediatePropagation();
};

function onPointerDown(event: PointerEvent) {
    // Decided once per gesture, so a slow second tap is dropped whole or delivered whole.
    eating =
        event.button === 0 &&
        isEcho(pressed, {
            clientX: event.clientX,
            clientY: event.clientY,
            layer: layerOf(event.target),
            timeStamp: event.timeStamp,
        });
    if (eating) {
        swallow(event);
        return;
    }
    // The kit closes on this press, and once the exit is over it no longer drops the second half itself.
    const { target } = event;
    if (!(target instanceof Element) || target.closest(SURFACE)) {
        return;
    }
    const scrim = target.closest<HTMLElement>(SCRIM);
    if (scrim) {
        const { clientX: x, clientY: y } = event;
        pressed = {
            at: event.timeStamp,
            layer: scrim,
            rect: { bottom: y + SLOP, left: x - SLOP, right: x + SLOP, top: y - SLOP },
            surface: scrim,
        };
    }
}

function onFollow(event: Event) {
    if (eating) {
        swallow(event);
    }
}

function onTouch(event: TouchEvent) {
    // Passive, so only hidden from the kit's touch outside-press; the click is dropped below.
    if (eating) {
        event.stopImmediatePropagation();
    }
}

function onClick(event: MouseEvent) {
    // A keyboard or assistive click has no position to repeat, and no pointerdown decided it.
    if (event.detail === 0 || !(event.target instanceof Element)) {
        eating = false;
        return;
    }
    if (eating) {
        swallow(event);
        // The record stays, so a third press inside the same window is dropped too.
        eating = false;
        return;
    }
    const control = event.target.closest(CONTROL);
    if (control) {
        pressed = {
            at: event.timeStamp,
            layer: control.closest(LAYER),
            rect: control.getBoundingClientRect(),
            surface: control.closest<HTMLElement>(SURFACE),
        };
    }
}

/**
 * A press that closes a dialog takes its overlay away at once, and one that opens a dialog puts
 * a backdrop under the pointer, so a double press's second half would dismiss the new dialog or
 * land on whatever is behind: a chip, a row, a control in the new sheet.
 */
if (typeof window !== "undefined") {
    const capture = { capture: true };
    window.addEventListener("pointerdown", onPointerDown, capture);
    for (const type of ["pointerup", "mousedown", "mouseup", "dblclick"] as const) {
        window.addEventListener(type, onFollow, capture);
    }
    for (const type of ["touchstart", "touchend"] as const) {
        window.addEventListener(type, onTouch, { capture: true, passive: true });
    }
    window.addEventListener("click", onClick, capture);
}
