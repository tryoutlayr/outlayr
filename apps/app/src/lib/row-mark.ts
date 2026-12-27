import { createSpring } from "./spring";

interface MarkOptions {
    /** The chosen item, as its state attribute says. */
    item: string;
    /** The one element inside the list that is drawn behind it. */
    mark: string;
}

/** Carries one mark from the chosen row or day to the next, so the choice travels and never blinks across a list. */
function followChoice(list: HTMLElement, { item: chosen, mark: drawn }: MarkOptions) {
    const mark = list.querySelector<HTMLElement>(drawn);
    if (!mark) {
        return;
    }
    let current: HTMLElement | undefined;
    let target = { height: 0, width: 0, x: 0, y: 0 };
    let resting = true;
    const spring = createSpring(target, "glide", (frame) => {
        resting = (["x", "y", "width", "height"] as const).every((side) => frame[side] === target[side]);
        mark.style.translate = `${frame.x}px ${frame.y}px`;
        mark.style.width = `${frame.width}px`;
        mark.style.height = `${frame.height}px`;
    });
    const update = (moved: boolean) => {
        const item = [...list.querySelectorAll<HTMLElement>(chosen)].find(
            (each) => each.offsetWidth > 0 && !each.closest("[data-flow-leaving]")
        );
        list.toggleAttribute("data-marked", Boolean(item));
        if (item !== current) {
            // Several rows can be lit, and only the one the mark is behind gives up its own fill and ring.
            delete current?.dataset.carried;
            if (item) {
                item.dataset.carried = "";
            }
        }
        if (!item) {
            current = undefined;
            return;
        }
        let x = 0;
        let y = 0;
        for (let each: Element | null = item; each instanceof HTMLElement && each !== list; each = each.offsetParent) {
            x += each.offsetLeft;
            y += each.offsetTop;
        }
        const next = { height: item.offsetHeight, width: item.offsetWidth, x, y };
        if ((["x", "y", "width", "height"] as const).every((side) => next[side] === target[side]) && current === item) {
            return;
        }
        // Rows that change places glide on this same spring. A row that opens pushes the others along itself.
        const stays = !current || (current === item && resting && !moved);
        target = next;
        current = item;
        if (stays) {
            spring.jump(next);
        } else {
            resting = false;
            spring.to(next);
        }
    };
    const changes = new MutationObserver(() => update(true));
    changes.observe(list, { attributeFilter: ["aria-pressed", "data-lit"], childList: true, subtree: true });
    const sizes = new ResizeObserver(() => update(false));
    sizes.observe(list);
    update(false);
    return () => {
        changes.disconnect();
        sizes.disconnect();
        spring.stop();
    };
}

export const rowMark = (list: HTMLElement | null) =>
    list ? followChoice(list, { item: '[data-row-head][data-lit="true"]', mark: "[data-row-mark]" }) : undefined;

export const dayMark = (grid: HTMLElement | null) =>
    grid ? followChoice(grid, { item: '[data-day][aria-pressed="true"]', mark: "[data-row-mark]" }) : undefined;
