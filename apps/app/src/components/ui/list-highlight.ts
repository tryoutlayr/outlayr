import type { KeyboardEvent, PointerEvent as ReactPointerEvent } from "react";

/** Safari ends a composition before its Enter arrives, and only the key code still tells them apart. */
export const isComposing = (event: KeyboardEvent) => event.nativeEvent.isComposing || event.keyCode === 229;

const fieldOf = (list: Element) => list.closest("[popover]")?.querySelector("input");

/**
 * For a list's `onPointerLeave`. The kit keeps the last row the pointer crossed highlighted, and Enter would pick it
 * over what was typed. With text typed the first match gets the highlight back. With none, `clear` takes it off the
 * list, or, where the kit has no way to, it returns to the chosen row.
 */
export function restHighlight(
    { currentTarget: list, pointerType }: ReactPointerEvent<HTMLElement>,
    clear?: () => void
) {
    if (pointerType === "touch") {
        return;
    }
    const rows = [...list.querySelectorAll<HTMLElement>("[role=option]:not([hidden], [aria-disabled=true])")];
    let [row] = rows;
    if (!fieldOf(list)?.value.trim()) {
        row = clear ? undefined : (rows.find((each) => each.ariaSelected === "true") ?? row);
    }
    if (row) {
        // A row takes the highlight from the pointer alone: the kit's select has no call for it.
        row.dispatchEvent(new PointerEvent("pointermove", { bubbles: true }));
    } else {
        clear?.();
    }
}

/** For a search field's `onKeyDown`. No search starts with a space, so in an empty field it picks, as Enter does. */
export function pickOnSpace(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key !== " " || event.currentTarget.value !== "" || isComposing(event)) {
        return;
    }
    event.preventDefault();
    event.currentTarget.closest("[popover]")?.querySelector<HTMLElement>("[role=option][data-highlighted]")?.click();
}
