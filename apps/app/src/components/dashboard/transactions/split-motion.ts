import { copyShown, flowsIn, still } from "@/components/ui/flow-motion";
import { createSpring } from "@/lib/spring";

interface Point {
    x: number;
    y: number;
}

/** Drawn at `start + travel * left`, where `left` runs from 1 in the old layout to 0 in the new one. */
interface Piece {
    fade: "in" | "out" | undefined;
    node: HTMLElement;
    start: Point;
    travel: Point;
    /** How much taller and wider the piece is in the new layout. */
    taller: number;
    wider: number;
}

type Places = ReadonlyMap<HTMLElement, DOMRect>;

const PARTS = "[data-parts]";
/** The spring counts to this, not to 1: it rests within a hundredth, which over 700 px would show. */
const OPEN = 1000;

function partsOf(box: HTMLElement): HTMLElement[] {
    return [...box.children].flatMap((child) => {
        if (!(child instanceof HTMLElement)) {
            return [];
        }
        return child.matches(PARTS) ? partsOf(child) : [child];
    });
}

const shownIn = (places: Places, node: HTMLElement) => {
    const place = places.get(node);
    return place && place.height > 0 ? place : undefined;
};

function between(from: DOMRect, to: DOMRect, end: boolean): Point {
    return { x: end ? from.right - to.right : from.left - to.left, y: from.top - to.top };
}

/** How far each node travels. A node only one layout shows goes with the next one that both show. */
function piecesOf(nodes: readonly HTMLElement[], old: Places, now: Places, outer: Point): Piece[] {
    const moves = nodes.map((node) => {
        const from = shownIn(old, node);
        const to = shownIn(now, node);
        return from && to ? between(from, to, node.dataset.end !== undefined) : undefined;
    });
    return nodes.flatMap<Piece>((node, index) => {
        const from = shownIn(old, node);
        const to = shownIn(now, node);
        const move = moves.slice(index).find((each) => each !== undefined) ?? outer;
        const travel = { x: move.x - outer.x, y: move.y - outer.y };
        if (to) {
            const wider = from && node.dataset.end === undefined ? to.width - from.width : 0;
            const taller = from ? to.height - from.height : 0;
            return [{ fade: from ? undefined : "in", node, start: { x: 0, y: 0 }, taller, travel, wider }];
        }
        if (!from) {
            return [];
        }
        Object.assign(node.style, {
            display: getComputedStyle(node).display === "none" ? "block" : "",
            left: "0",
            position: "absolute",
            top: "0",
            width: `${from.width}px`,
        });
        const base = node.getBoundingClientRect();
        const start = {
            x: from.left - base.left - outer.x - travel.x,
            y: from.top - base.top - outer.y - travel.y,
        };
        return [{ fade: "out", node, start, taller: 0, travel, wider: 0 }];
    });
}

/** A deleted row lays itself out by the width of the list, and has to fade out in the layout it was deleted from. */
function keepWidth(copy: HTMLElement) {
    const holder = document.createElement("div");
    const { height, left, top, width } = copy.style;
    Object.assign(holder.style, { containerType: "inline-size", height, left, position: "absolute", top, width });
    Object.assign(copy.style, { left: "0", top: "0" });
    holder.dataset.flowHold = "";
    copy.replaceWith(holder);
    holder.append(copy);
}

/**
 * Opens and closes the entry pane beside the list. The list takes its final layout at once, so a long list is laid out
 * once and not on every frame. Then one value draws the pane, the rows and the parts of each row on their way over
 * from the old layout, and closing halfway turns that value around.
 */
export function createSplitMotion() {
    let grid: HTMLElement | null = null;
    let dock: HTMLElement | null = null;
    let leaving: { copy: HTMLElement; place: DOMRect; scrolls: readonly number[] } | undefined;
    let pieces: readonly Piece[] = [];
    let slides: { distance: number; edge: number; list: HTMLElement; node: HTMLElement } | undefined;
    let widened: HTMLElement | undefined;
    let at = 0;
    let goal = 0;
    let split: boolean | undefined;
    /** Where the list was scrolled before the pane opened, and where that left it. */
    let scrolled: { closed: number; open: number } | undefined;

    const clear = () => {
        for (const { fade, node } of pieces) {
            if (fade) {
                node.inert = false;
            }
            for (const name of [
                "clip-path",
                "display",
                "left",
                "opacity",
                "position",
                "top",
                "transform",
                "transition",
                "width",
            ]) {
                node.style.removeProperty(name);
            }
            if (node.matches(PARTS)) {
                node.style.removeProperty("background-color");
            }
            node.style.removeProperty("--tx-reach");
            node.style.removeProperty("--tx-drop");
            node.parentElement?.style.removeProperty("overflow");
        }
        pieces = [];
        if (slides) {
            slides.list.style.clipPath = "";
            slides.node.style.transform = "";
            slides = undefined;
        }
        if (widened) {
            widened.style.marginRight = "";
            widened.style.paddingRight = "";
            widened = undefined;
        }
    };

    const draw = () => {
        const left = Math.abs(goal - at) / OPEN;
        for (const { fade, node, start, taller, travel, wider } of pieces) {
            node.style.transform = `translate(${start.x + travel.x * left}px, ${start.y + travel.y * left}px)`;
            if (fade) {
                node.style.opacity = `${Math.max(0, fade === "in" ? 1 - 2 * left : 2 * left - 1)}`;
            } else if (node.dataset.state !== undefined && node.dataset.state !== "rest") {
                // Read by the ring around the row, and set on no other: it restyles all the row holds.
                node.style.setProperty("--tx-reach", `${wider * left}px`);
                node.style.setProperty("--tx-drop", `${taller * left}px`);
            } else if (wider > 0 && !node.matches(PARTS)) {
                node.style.clipPath = `inset(0 ${wider * left}px 0 0)`;
            }
        }
        if (slides) {
            const { distance, edge, list, node } = slides;
            const x = distance * (1 - at / OPEN);
            node.style.transform = `translateX(${x}px)`;
            // What the list still draws past the pane's edge would show through the pane.
            list.style.clipPath = `inset(0 ${edge - x}px 0 0)`;
        }
    };

    const spring = createSpring({ at: 0 }, "settle", (frame) => {
        ({ at } = frame);
        if (at === goal) {
            clear();
            leaving?.copy.remove();
            leaving = undefined;
        } else {
            draw();
        }
    });

    const jump = () => {
        leaving?.copy.remove();
        leaving = undefined;
        clear();
        goal = split ? OPEN : 0;
        spring.jump({ at: goal });
    };

    const flip = (box: HTMLElement, list: HTMLElement, open: boolean) => {
        const roots = [...box.querySelectorAll<HTMLElement>(PARTS)].filter(
            (node) => !node.parentElement?.closest(PARTS)
        );
        const nodes = roots.flatMap((root) => [root, ...partsOf(root)]);
        const measure = (): Places => new Map(nodes.map((node) => [node, node.getBoundingClientRect()] as const));
        const flows = flowsIn(box);

        if (dock) {
            dock.style.display = "none";
        }
        const scroll = list.scrollTop;
        box.toggleAttribute("data-split", !open);
        list.scrollTop = scroll;
        for (const flow of flows) {
            flow.settle();
        }
        for (const copy of list.querySelectorAll<HTMLElement>("[data-flow-out]")) {
            keepWidth(copy);
        }
        const old = measure();
        const oldView = list.getBoundingClientRect();
        const { width } = getComputedStyle(list);

        box.toggleAttribute("data-split", open);
        for (const flow of flows) {
            flow.rebase();
        }
        if (dock) {
            dock.style.display = "";
        }
        const narrower = Number.parseFloat(width) - Number.parseFloat(getComputedStyle(list).width);
        if (narrower > 0) {
            // The list clips what it scrolls, and its rows still reach across the whole old width.
            const { marginRight, paddingRight } = getComputedStyle(list);
            list.style.marginRight = `calc(${marginRight} - ${narrower}px)`;
            list.style.paddingRight = `calc(${paddingRight} + ${narrower}px)`;
            widened = list;
        }

        const seen = (place: DOMRect | undefined) =>
            place !== undefined && place.height > 0 && place.bottom > oldView.top && place.top < oldView.bottom;
        const anchor =
            roots.find((root) => root.dataset.state === "selected" && seen(old.get(root))) ??
            roots.find((root) => root.dataset.state !== undefined && seen(old.get(root)));
        if (!open && scrolled?.open === scroll) {
            list.scrollTop = scrolled.closed;
        } else if (scroll === 0 || !anchor) {
            list.scrollTop = 0;
        } else {
            list.scrollTop += anchor.getBoundingClientRect().top - (old.get(anchor)?.top ?? 0);
        }
        scrolled = open ? { closed: scroll, open: list.scrollTop } : undefined;

        const now = measure();
        const visible = roots.filter((root) => seen(old.get(root)) || seen(now.get(root)));
        const shells = piecesOf(visible, old, now, { x: 0, y: 0 });
        pieces = [
            ...shells,
            ...shells.flatMap((shell) => (shell.fade ? [] : piecesOf(partsOf(shell.node), old, now, shell.travel))),
        ];
        for (const { fade, node } of pieces) {
            if (fade) {
                node.style.transition = "none";
                node.inert = fade === "out";
            }
            if (node.dataset.state !== undefined && node.dataset.state !== "rest") {
                // The hover fill only covers the row itself, and the ring still reaches past it.
                node.style.backgroundColor = "transparent";
            }
            // A cell that clips its own text would clip the parts on their way to it.
            const { parentElement } = node;
            if (parentElement?.matches(PARTS)) {
                parentElement.style.overflow = "visible";
            }
        }
    };

    const slide = (box: HTMLElement, list: HTMLElement, open: boolean) => {
        const end = box.parentElement?.getBoundingClientRect().right ?? window.innerWidth;
        const reach = list.getBoundingClientRect().right;
        if (open) {
            leaving?.copy.remove();
            leaving = undefined;
            const left = dock?.getBoundingClientRect().left ?? end;
            slides = dock ? { distance: end - left, edge: reach - left, list, node: dock } : undefined;
            return;
        }
        if (!leaving) {
            return;
        }
        const { copy, place, scrolls } = leaving;
        const origin = box.getBoundingClientRect();
        Object.assign(copy.style, {
            borderInlineStartWidth: "1px",
            display: "flex",
            height: `${place.height}px`,
            left: `${place.left - origin.left}px`,
            position: "absolute",
            top: `${place.top - origin.top}px`,
            transform: "",
            width: `${place.width}px`,
        });
        box.append(copy);
        for (const [index, node] of [...copy.querySelectorAll("*")].entries()) {
            const top = scrolls[index] ?? 0;
            if (top > 0) {
                node.scrollTop = top;
            }
        }
        slides = { distance: end - place.left, edge: reach - place.left, list, node: copy };
    };

    return {
        /** For the pane: what it showed stays on screen while it slides out. */
        dock: (node: HTMLElement | null) => {
            if (!node) {
                return undefined;
            }
            dock = node;
            return () => {
                const drawn = node.style.transform;
                node.style.transform = "";
                const place = node.getBoundingClientRect();
                node.style.transform = drawn;
                const copy = copyShown(node);
                if (copy instanceof HTMLElement && place.width > 0) {
                    still(copy);
                    leaving = { copy, place, scrolls: [...node.querySelectorAll("*")].map((each) => each.scrollTop) };
                }
                dock = null;
            };
        },
        grid: (node: HTMLElement | null) => {
            grid = node;
            return () => {
                grid = null;
                split = undefined;
                spring.stop();
                clear();
                leaving = undefined;
            };
        },
        /** Runs in the commit that changes the layout, before anything is painted. */
        to: (open: boolean, wide: boolean) => {
            const list = grid?.querySelector<HTMLElement>("[data-ledger-rows]");
            const first = split === undefined;
            if (open === split) {
                return;
            }
            split = open;
            clear();
            if (!grid || !list || first || !wide) {
                scrolled = undefined;
                jump();
                return;
            }
            flip(grid, list, open);
            slide(grid, list, open);
            goal = open ? OPEN : 0;
            // The spring first writes on the next frame, and this one is painted before that.
            draw();
            spring.to({ at: goal });
        },
    };
}
