import { createSpring } from "./spring";

export interface Selection {
    x: number;
    y: number;
    width: number;
    height: number;
}

// Base UI owns selection. Observing its committed state also covers uncontrolled groups and URL changes.
export function observeSelection(list: HTMLElement, select?: (box: Selection | null) => void) {
    const selector =
        ':scope > [role="tab"][data-active], :scope > a[aria-current="page"], :scope > [data-slot="toggle-group-item"][data-pressed]';
    let written = list.scrollLeft;
    const scroll = createSpring({ left: written }, "settle", ({ left }) => {
        list.scrollLeft = left;
        written = list.scrollLeft;
    });
    // A person's own scroll wins over the glide.
    list.addEventListener("wheel", scroll.stop, { passive: true });
    list.addEventListener("touchmove", scroll.stop, { passive: true });
    let first = true;
    let line: ReturnType<typeof createSpring<"x" | "y" | "width">> | undefined;
    function update() {
        const item = list.querySelector<HTMLElement>(selector);
        if (!item?.offsetWidth) {
            select?.(null);
            return;
        }
        const { offsetLeft: x, offsetTop: y, offsetWidth: width, offsetHeight: height } = item;
        select?.({ x, y, width, height });
        const underline = list.querySelector<HTMLElement>(":scope > [data-underline]");
        if (underline) {
            const next = { x, y: y + height + (underline.dataset.underline === "below" ? 3 : -2), width };
            if (line) {
                line.to(next);
            } else {
                line = createSpring(next, "settle", (frame) => {
                    underline.style.translate = `${frame.x}px ${frame.y}px`;
                    underline.style.width = `${frame.width}px`;
                });
                line.jump(next);
                list.dataset.measured = "";
            }
        }
        if (list.scrollWidth > list.clientWidth) {
            const left = Math.max(
                0,
                Math.min(
                    list.scrollWidth - list.clientWidth,
                    Math.min(x - 4, Math.max(list.scrollLeft, x + width + 4 - list.clientWidth))
                )
            );
            if (first) {
                scroll.jump({ left });
            } else {
                if (written !== list.scrollLeft) {
                    scroll.jump({ left: list.scrollLeft });
                }
                scroll.to({ left });
            }
        }
        first = false;
    }
    const resize = new ResizeObserver(update);
    function watchItems() {
        resize.disconnect();
        resize.observe(list);
        for (const item of list.querySelectorAll(':scope > :is(button, a, [role="tab"])')) {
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
        attributeFilter: ["data-active", "aria-current", "data-pressed"],
        childList: true,
        subtree: true,
    });
    watchItems();
    update();
    return () => {
        list.removeEventListener("wheel", scroll.stop);
        list.removeEventListener("touchmove", scroll.stop);
        changes.disconnect();
        resize.disconnect();
        scroll.stop();
        line?.stop();
    };
}
