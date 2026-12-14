/** Windows' default double-click time: a second press sooner than this is part of the same gesture. */
const DOUBLE_PRESS_MS = 500;

const SURFACE = '[role="dialog"], [role="alertdialog"]';
const CONTROL = 'button, a[href], input[type="submit"], [role="button"]';

type Point = Pick<MouseEvent, "clientX" | "clientY" | "timeStamp">;

interface Pressed {
    at: number;
    rect: Pick<DOMRect, "bottom" | "left" | "right" | "top">;
    surface: Pick<HTMLElement, "dataset" | "isConnected">;
}

let pressed: Pressed | null = null;
let eating = false;

const closed = (surface: Pressed["surface"]) =>
    !surface.isConnected || Object.hasOwn(surface.dataset, "closed") || Object.hasOwn(surface.dataset, "endingStyle");

const within = ({ rect }: Pressed, event: Point) =>
    event.clientX >= rect.left &&
    event.clientX <= rect.right &&
    event.clientY >= rect.top &&
    event.clientY <= rect.bottom;

/** Whether a press is the second half of a double press on a control whose surface the first half closed. */
export function isEcho(last: Pressed | null, event: Point) {
    return last !== null && event.timeStamp - last.at <= DOUBLE_PRESS_MS && within(last, event) && closed(last.surface);
}

const swallow = (event: Event) => {
    event.preventDefault();
    event.stopImmediatePropagation();
};

function onPointerDown(event: PointerEvent) {
    // Decided once per gesture, so a slow second tap is dropped whole or delivered whole.
    eating = isEcho(pressed, event);
    if (eating) {
        swallow(event);
    }
}

function onFollow(event: Event) {
    if (eating) {
        swallow(event);
    }
}

function onTouch(event: TouchEvent) {
    // Passive, so only hidden from Base UI's touch outside-press; the click is dropped below.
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
        eating = false;
        pressed = null;
        return;
    }
    const control = event.target.closest(CONTROL);
    const surface = control?.closest<HTMLElement>(SURFACE);
    pressed = control && surface ? { at: event.timeStamp, rect: control.getBoundingClientRect(), surface } : null;
}

/**
 * A press that closes a dialog takes its overlay away at once, so a double tap's second press
 * would land on whatever is behind: a chip, a row, or the sheet the first press opened.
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
