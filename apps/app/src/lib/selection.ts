import { createSpring } from "./spring";

export interface Selection {
    x: number;
    y: number;
    width: number;
    height: number;
}

const ITEMS = ':scope > :is(button, a, [role="tab"])';

// The parts own selection. Observing their committed state also covers uncontrolled groups and URL changes.
export function observeSelection(list: HTMLElement, select?: (box: Selection | null) => void) {
    const selector =
        ':scope > [role="tab"][aria-selected="true"], :scope > a[aria-current="page"], :scope > [role="radio"][data-checked], :scope > [data-slot="toggle"][data-pressed]';
    let written = list.scrollLeft;
    const scroll = createSpring({ left: written }, "settle", ({ left }) => {
        // Someone else scrolled: a finger, a wheel, or Base UI revealing the focused tab. That wins.
        if (Math.abs(list.scrollLeft - written) > 1) {
            scroll.stop();
            return;
        }
        list.scrollLeft = left;
        written = list.scrollLeft;
    });
    let shown: HTMLElement | undefined;
    let room = 0;
    let underline: HTMLElement | null = null;
    let line: ReturnType<typeof createSpring<"x" | "y" | "width">> | undefined;
    function update() {
        // A scroller clips the lifted glass above and below, so a list scrolls only once a label overflows. The items
        // decide, because the travelling glass adds to scrollWidth, and offsets round by up to a pixel.
        const fitted = list.dataset.fits !== undefined;
        const fits = [...list.querySelectorAll<HTMLElement>(ITEMS)].every(
            (each) => each.offsetLeft + Math.max(each.offsetWidth, each.scrollWidth) <= list.clientWidth + 1
        );
        list.toggleAttribute("data-fits", fits);
        const item = list.querySelector<HTMLElement>(selector);
        if (!item?.offsetWidth) {
            select?.(null);
            return;
        }
        const { offsetLeft: x, offsetTop: y, offsetWidth: width, offsetHeight: height } = item;
        select?.({ x, y, width, height });
        const mark = list.querySelector<HTMLElement>(":scope > [data-underline]");
        if (mark) {
            const next = { x, y: y + height - 2, width };
            // Base UI mounts a new indicator after a list had no selection.
            if (line && mark === underline) {
                line.to(next);
            } else {
                line?.stop();
                underline = mark;
                line = createSpring(next, "settle", (frame) => {
                    mark.style.translate = `${frame.x}px ${frame.y}px`;
                    mark.style.width = `${frame.width}px`;
                });
                line.jump(next);
                list.dataset.measured = "";
            }
        }
        // A label that resizes must not undo a person's scroll. Only a new choice, a new width or a first overflow
        // glides.
        if (!fits && (item !== shown || fitted || list.clientWidth !== room)) {
            const end = Math.max(list.scrollLeft, x + width + 4 - list.clientWidth);
            const left = Math.max(0, Math.min(list.scrollWidth - list.clientWidth, x - 4, end));
            if (!shown || written !== list.scrollLeft) {
                written = list.scrollLeft;
                scroll.jump({ left: shown ? written : left });
            }
            scroll.to({ left });
        }
        shown = item;
        room = list.clientWidth;
    }
    const resize = new ResizeObserver(update);
    function watchItems() {
        resize.disconnect();
        resize.observe(list);
        for (const item of list.querySelectorAll(ITEMS)) {
            resize.observe(item);
        }
    }
    const changes = new MutationObserver((records) => {
        if (records.some((record) => record.target === list && record.type === "childList")) {
            watchItems();
        } else if (!records.some((record) => record.type === "attributes")) {
            return;
        }
        update();
    });
    changes.observe(list, {
        attributeFilter: ["aria-selected", "aria-current", "data-checked", "data-pressed"],
        childList: true,
        subtree: true,
    });
    watchItems();
    update();
    return () => {
        changes.disconnect();
        resize.disconnect();
        scroll.stop();
        line?.stop();
        delete list.dataset.fits;
    };
}

// Refs are typed as nullable, though React 19 calls one with a cleanup only on mount.
export const selectionRef = (list: HTMLElement | null) => (list ? observeSelection(list) : undefined);
