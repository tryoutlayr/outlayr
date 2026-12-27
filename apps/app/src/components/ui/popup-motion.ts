import { createSpring } from "@/lib/spring";

import "./popup-motion.css";

export const POPUP_MOTION = "app-popup-motion origin-(--transform-origin)";

const ACTIVE = '[data-highlighted], [cmdk-item][aria-selected="true"], [data-slot="menu-sub-trigger"][data-popup-open]';
const BUTTON = ':is(button[data-cursor], [data-buttons="all"] button):enabled';
/** Focus outranks a resting pointer, because Enter presses it. Then the selected row, if the list has one. */
const CHOICES = [`${BUTTON}:focus-visible`, `${BUTTON}:hover`, `${BUTTON}:focus`, 'button[data-cursor="on"]:enabled'];

function chosenButton(list: HTMLElement) {
    for (const choice of CHOICES) {
        const item = list.querySelector<HTMLElement>(choice);
        if (item) {
            return item;
        }
    }
    return null;
}

const within = (value: number, limit: number) => Math.max(-limit, Math.min(limit, value));

/** List coordinates, which a scaling popup and a scrolling list leave alone. */
function boxIn(list: HTMLElement, item: HTMLElement) {
    let x = 0;
    let y = 0;
    for (let node: Element | null = item; node instanceof HTMLElement && node !== list; node = node.offsetParent) {
        x += node.offsetLeft;
        y += node.offsetTop;
    }
    return { x, y, width: item.offsetWidth, height: item.offsetHeight };
}

/** Plain buttons have no active item of their own, so focus and the pointer choose it. */
function trackButtons(list: HTMLElement, sync: () => void) {
    const events = new AbortController();
    const { signal } = events;
    list.addEventListener(
        "pointermove",
        ({ target }) => {
            // The mark waits on its last row while the pointer crosses a gap.
            const row = target instanceof Element ? target.closest<HTMLElement>(BUTTON) : null;
            if (!row) {
                return;
            }
            // A clicked row keeps focus, so the pointer takes it along: Enter then presses the marked row.
            const focused = document.activeElement;
            if (focused !== row && focused?.matches(`${BUTTON}:not(:focus-visible)`) && list.contains(focused)) {
                row.focus({ preventScroll: true });
            }
            sync();
        },
        { signal }
    );
    for (const event of ["focusin", "pointerleave"]) {
        list.addEventListener(event, sync, { signal });
    }
    list.addEventListener(
        "focusout",
        ({ relatedTarget }) => {
            // Between two rows no row has focus, and the mark would restart instead of travelling.
            if (!(relatedTarget instanceof Node && list.contains(relatedTarget))) {
                sync();
            }
        },
        { signal }
    );
    if (list.dataset.buttons === "native") {
        return () => events.abort();
    }
    const columns = Number(list.dataset.columns ?? 1);
    const steps = new Map([
        ["ArrowDown", columns],
        ["ArrowUp", -columns],
        ...(columns > 1
            ? ([
                  ["ArrowRight", 1],
                  ["ArrowLeft", -1],
              ] as const)
            : []),
    ]);
    list.addEventListener(
        "keydown",
        (event) => {
            const step = steps.get(event.key);
            const from = event.target;
            if (event.defaultPrevented || !step || !(from instanceof HTMLElement) || !from.matches(BUTTON)) {
                return;
            }
            const items = [...list.querySelectorAll<HTMLElement>(BUTTON)];
            const next = items[items.indexOf(from) + step];
            if (next) {
                event.preventDefault();
                next.focus();
            }
        },
        { signal }
    );
    return () => events.abort();
}

/** One mark per list. It follows the item the library already chose, so Enter, typeahead and focus stay its own. */
export function highlightList(list: HTMLElement | null) {
    if (!list) {
        return;
    }
    list.dataset.travel = "";
    let current: HTMLElement | null = null;
    let target = { x: 0, y: 0, width: 0, height: 0 };
    let painted: Readonly<typeof target> = target;
    const spring = createSpring(target, "track", (frame) => {
        painted = frame;
        list.style.setProperty("--mark-x", `${frame.x}px`);
        list.style.setProperty("--mark-y", `${frame.y}px`);
        list.style.setProperty("--mark-width", `${frame.width}px`);
        list.style.setProperty("--mark-height", `${frame.height}px`);
    });
    const show = (item: HTMLElement | null) => {
        if (!item?.offsetHeight) {
            current = null;
            spring.stop();
            delete list.dataset.mark;
            return;
        }
        const next = boxIn(list, item);
        if (item === current && (["x", "y", "width", "height"] as const).every((side) => next[side] === target[side])) {
            return;
        }
        if (current?.isConnected) {
            const dx = painted.x - next.x;
            const dy = painted.y - next.y;
            // From rest it crosses a heading or a column. Behind a held key, or on a jump, it starts on the new item.
            const reach = Math.hypot(painted.x - target.x, painted.y - target.y) > 1 ? 1.1 : 3;
            if (Math.abs(dy) > next.height * reach || Math.abs(dx) > next.width * reach) {
                spring.jump({
                    ...next,
                    x: next.x + within(dx, next.width / 2),
                    y: next.y + within(dy, next.height / 2),
                });
            }
            spring.to(next);
        } else {
            spring.jump(next);
        }
        // Clearing a search makes cmdk choose the first row but leaves the list scrolled past it.
        if (item !== current && item.hasAttribute("cmdk-item") && next.y + next.height <= list.scrollTop) {
            list.scrollTop = next.y - next.height;
        }
        target = next;
        current = item;
        list.dataset.mark = item.matches('[data-variant="destructive"], .text-destructive') ? "spend" : "active";
    };
    const buttons = list.dataset.buttons !== undefined;
    const sync = () => show(buttons ? chosenButton(list) : list.querySelector<HTMLElement>(ACTIVE));
    const release = buttons ? trackButtons(list, sync) : undefined;
    const changes = new MutationObserver(sync);
    changes.observe(list, {
        subtree: true,
        childList: true,
        attributeFilter: ["data-highlighted", "data-popup-open", "aria-selected", "data-cursor", "hidden"],
    });
    const sizes = new ResizeObserver(sync);
    sizes.observe(list);
    sync();
    return () => {
        sizes.disconnect();
        changes.disconnect();
        release?.();
        spring.stop();
    };
}

const sizeOf = (popup: HTMLElement) => ({ width: popup.offsetWidth, height: popup.offsetHeight });

/** Eases a popup to the size its content asks for. The content is clipped on the way, never scaled. */
export function popupMotion(popup: HTMLElement | null) {
    if (!popup) {
        return;
    }
    const opened = performance.now();
    let natural = sizeOf(popup);
    let moving = false;
    const release = () => {
        moving = false;
        popup.style.width = "";
        popup.style.height = "";
        delete popup.dataset.resizing;
    };
    const spring = createSpring(natural, "settle", (frame) => {
        if (frame.width === natural.width && frame.height === natural.height) {
            release();
            return;
        }
        moving = true;
        popup.dataset.resizing = "";
        popup.style.width = `${frame.width}px`;
        popup.style.height = `${frame.height}px`;
    });
    const changes = new MutationObserver(() => {
        const { width, height } = popup.style;
        popup.style.width = "";
        popup.style.height = "";
        const next = sizeOf(popup);
        popup.style.width = width;
        popup.style.height = height;
        if (!next.height || (next.width === natural.width && next.height === natural.height)) {
            return;
        }
        const from = natural;
        natural = next;
        // Content that lands while the popup is still opening belongs to the opening.
        if (performance.now() - opened < 100) {
            spring.jump(next);
            return;
        }
        if (!moving) {
            spring.jump(from);
        }
        spring.to(next);
    });
    changes.observe(popup, { subtree: true, childList: true, characterData: true, attributeFilter: ["hidden"] });
    // A window resize or a disclosure with its own transition moves the resting size without a mutation.
    const sizes = new ResizeObserver(() => {
        if (!moving) {
            natural = sizeOf(popup);
        }
    });
    sizes.observe(popup);
    return () => {
        sizes.disconnect();
        changes.disconnect();
        spring.stop();
        release();
    };
}

const EDGE = new Map([
    ["center", 0.5],
    ["end", 1],
]);

/** Each menu and tooltip is its own Base UI root, so the arriving one takes over the leaving neighbour's place. */
export function glideFromNeighbour(popup: HTMLElement | null) {
    if (!popup) {
        return;
    }
    let glide: ReturnType<typeof createSpring<"x" | "y">> | undefined;
    let shift = { x: 0, y: 0 };
    const arrive = () => {
        const { slot, side, align } = popup.dataset;
        delete popup.dataset.handedOff;
        delete popup.dataset.arriving;
        const leaving = [
            ...document.querySelectorAll<HTMLElement>(`[data-slot="${slot}"][data-closed]:not([data-handed-off])`),
        ].find((other) => other !== popup && other.dataset.side === side && other.checkVisibility());
        if (!leaving) {
            return;
        }
        const from = leaving.getBoundingClientRect();
        const box = popup.getBoundingClientRect();
        const x = from.left - (box.left - shift.x) + (from.width - box.width) * (EDGE.get(align ?? "") ?? 0);
        const y = from.top - (box.top - shift.y);
        if (Math.hypot(x, y) > 160) {
            return;
        }
        leaving.dataset.handedOff = "";
        popup.dataset.arriving = "";
        glide ??= createSpring({ x, y }, "track", (frame) => {
            shift = { ...frame };
            popup.style.translate = `${frame.x}px ${frame.y}px`;
        });
        glide.jump({ x, y });
        glide.to({ x: 0, y: 0 });
    };
    // The first size report comes after Base UI has placed the popup and before it paints.
    const arrival = new ResizeObserver(() => {
        arrival.disconnect();
        arrive();
    });
    arrival.observe(popup);
    // Base UI keeps the element when a popup reopens before its exit ends, so no ref runs again. One still on its way
    // to its anchor carries on from there.
    const reopened = new MutationObserver(() => {
        if (popup.dataset.open !== undefined) {
            arrive();
        }
    });
    reopened.observe(popup, { attributeFilter: ["data-open"] });
    return () => {
        arrival.disconnect();
        reopened.disconnect();
        glide?.stop();
        delete popup.dataset.arriving;
        popup.style.translate = "";
    };
}

export function menuMotion(menu: HTMLElement | null) {
    const parts = [popupMotion(menu), highlightList(menu), glideFromNeighbour(menu)];
    return () => {
        for (const stop of parts) {
            stop?.();
        }
    };
}
