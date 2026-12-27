import { createSpring } from "./spring";

const MARK = "[data-flow]";

interface Point {
    x: number;
    y: number;
}

interface Place {
    /** The nearest marked ancestor, which carries this element along when it travels. */
    carrier: Place | undefined;
    height: number;
    node: HTMLElement;
    /** Where layout puts it, and where it is drawn, both from its carrier's corner. */
    drawn: Point;
    rest: Point;
    spring: ReturnType<typeof createSpring<"x" | "y">>;
    width: number;
}

const markedIn = (nodes: NodeList) =>
    [...nodes].filter((node): node is HTMLElement => node instanceof HTMLElement && node.matches(MARK));

function drawnAt(place: Place | undefined): Point {
    if (!place) {
        return { x: 0, y: 0 };
    }
    const from = drawnAt(place.carrier);
    return { x: from.x + place.drawn.x, y: from.y + place.drawn.y };
}

function shift({ drawn, node, rest }: Place) {
    const x = drawn.x - rest.x;
    const y = drawn.y - rest.y;
    node.style.translate = x || y ? `${x}px ${y}px` : "";
    // A row's own CSS transition would trail the spring.
    node.style.transition = x || y ? "none" : "";
}

/** Offsets ignore scrolling and any travel in progress, which client rectangles do not. */
function offsetIn(root: HTMLElement, node: HTMLElement) {
    let x = 0;
    let y = 0;
    for (let each: Element | null = node; each instanceof HTMLElement && each !== root; each = each.offsetParent) {
        x += each.offsetLeft;
        y += each.offsetTop;
    }
    return { x, y };
}

function scrollerOf(root: HTMLElement) {
    for (let node = root.parentElement; node; node = node.parentElement) {
        if (/auto|scroll/u.test(getComputedStyle(node).overflowY)) {
            return node;
        }
    }
    return document.documentElement;
}

/** A lone table row has no columns to size its cells, so its copy borrows them from a row that is still there. */
function standIn(node: HTMLElement, table: HTMLTableElement | null) {
    const copy = node.cloneNode(true);
    if (!(copy instanceof HTMLElement)) {
        return null;
    }
    if (!(copy instanceof HTMLTableRowElement)) {
        return copy;
    }
    const model = [...(table?.rows ?? [])].find((row) => row !== node && row.cells.length === copy.cells.length);
    if (!table || !model) {
        return null;
    }
    if (getComputedStyle(model).display !== "table-row") {
        return copy;
    }
    for (const [index, cell] of [...copy.cells].entries()) {
        cell.style.width = `${model.cells[index]?.offsetWidth ?? 0}px`;
    }
    const shell = document.createElement("table");
    shell.className = table.className;
    shell.style.tableLayout = "fixed";
    const body = document.createElement("tbody");
    body.append(copy);
    shell.append(body);
    return shell;
}

/**
 * Glides the `data-flow` elements inside `root` to their new places when React adds, removes or reorders any of them.
 * A new one fades in once its gap opens, and a removed one fades out where it stood. The value is the element's key.
 */
export function reflow(root: HTMLElement | null) {
    if (!root) {
        return;
    }
    if (getComputedStyle(root).position === "static") {
        root.style.position = "relative";
    }
    const scroller = scrollerOf(root);
    const events = new AbortController();
    const leaving = new Set<HTMLElement>();
    let places = new Map<string, Place>();
    let { scrollTop } = scroller;

    const placeOf = (node: HTMLElement) => {
        const place: Place = {
            carrier: undefined,
            drawn: { x: 0, y: 0 },
            height: 0,
            node,
            rest: { x: 0, y: 0 },
            spring: createSpring({ x: 0, y: 0 }, "glide", (frame) => {
                place.drawn = { ...frame };
                shift(place);
            }),
            width: 0,
        };
        return place;
    };

    /** Where the scroller's window is, from the root's corner, so that nothing out of sight is animated. */
    const sight = () => {
        const top = scroller.getBoundingClientRect().top - root.getBoundingClientRect().top;
        const start = scroller === document.documentElement ? top + scroller.scrollTop : top;
        return (y: number, height: number) => y < start + scroller.clientHeight && y + height > start;
    };

    /** Reads every place. `arrived` is null when nothing changed but the room around the elements. */
    const settle = (arrived: ReadonlySet<Node> | null) => {
        const before = places;
        const seen = new Map([...before.values()].map((place) => [place.node, { at: drawnAt(place), place }] as const));
        const seenAt = sight();
        const marked = [...root.querySelectorAll<HTMLElement>(MARK)].filter(
            (node) => !node.closest("[data-flow-leaving]")
        );
        // Reads first, then writes, so a long list lays out once.
        const read = marked.map((node) => ({
            height: node.offsetHeight,
            node,
            offset: offsetIn(root, node),
            width: node.offsetWidth,
        }));
        places = new Map();
        const byNode = new Map<Element, { offset: Point; place: Place }>();
        for (const { height, node, offset, width } of read) {
            const key = node.dataset.flow ?? "";
            const holder = node.parentElement?.closest(MARK);
            const carrier = holder ? byNode.get(holder) : undefined;
            const same = seen.get(node);
            const former = same ? undefined : before.get(key);
            // A row React rebuilt in another group is the same row to a person, so it leaves from its old place.
            const rebuilt = former && [...(arrived ?? [])].some((each) => each.contains(node));
            const from = same?.at ?? (rebuilt ? drawnAt(former) : undefined);
            const place = same?.place ?? placeOf(node);
            const { rest: last, carrier: lastCarrier } = place;
            const next = { x: offset.x - (carrier?.offset.x ?? 0), y: offset.y - (carrier?.offset.y ?? 0) };
            const travelling = place.drawn.x !== last.x || place.drawn.y !== last.y;
            Object.assign(place, { carrier: carrier?.place, height, rest: next, width });
            byNode.set(node, { offset, place });
            places.set(key, place);
            if (!from || (!arrived && !travelling)) {
                place.spring.jump(next);
                continue;
            }
            if (!seenAt(from.y, height) && !seenAt(offset.y, height)) {
                place.spring.jump(next);
                continue;
            }
            if (!same || lastCarrier !== place.carrier) {
                const base = drawnAt(place.carrier);
                place.spring.jump({ x: from.x - base.x, y: from.y - base.y });
            }
            if (place.drawn.x !== next.x || place.drawn.y !== next.y) {
                shift(place);
            }
            place.spring.to(next);
        }
        for (const { node, spring } of before.values()) {
            if (!byNode.has(node)) {
                spring.stop();
            }
        }
        return before;
    };

    const style = getComputedStyle(root);
    const fade = (node: HTMLElement, frames: Keyframe[], duration: string, delay = 0) =>
        node.animate(frames, {
            delay,
            duration: Number.parseFloat(style.getPropertyValue(duration)),
            easing: style.getPropertyValue("--ease-app-dissolve").trim() || "ease-out",
            fill: "both",
        });

    /** Puts a copy of a removed element back where the element was. */
    const stay = (place: Place, parent: HTMLElement) => {
        const table = parent.closest("table");
        const copy = standIn(place.node, place.node instanceof HTMLTableRowElement ? table : null);
        if (!copy) {
            return null;
        }
        copy.inert = true;
        copy.ariaHidden = "true";
        copy.dataset.flowLeaving = "";
        for (const each of [copy, ...copy.querySelectorAll("[id]")]) {
            each.removeAttribute("id");
        }
        // A copy plays no animation, so an amount already on its way out would stand on top of the new one.
        for (const each of copy.querySelectorAll(".app-money-out")) {
            each.remove();
        }
        for (const each of copy.querySelectorAll<HTMLElement>(MARK)) {
            // A row that moved on to another group is already travelling there.
            each.style.visibility = places.has(each.dataset.flow ?? "") ? "hidden" : "";
        }
        Object.assign(copy.style, {
            height: `${place.height}px`,
            left: "0",
            margin: "0",
            pointerEvents: "none",
            position: "absolute",
            top: "0",
            translate: "",
            width: `${place.width}px`,
        });
        (copy instanceof HTMLTableElement ? (table?.parentElement ?? parent) : parent).append(copy);
        return copy;
    };

    let held = 0;
    const hold = createSpring({ room: 0 }, "glide", ({ room }) => {
        root.style.minHeight = room ? `${held + room}px` : "";
    });

    const changes = new MutationObserver((records) => {
        const arrived = new Set<Node>();
        const gone: { node: HTMLElement; parent: HTMLElement }[] = [];
        for (const { addedNodes, removedNodes, target } of records) {
            for (const node of markedIn(addedNodes)) {
                arrived.add(node);
            }
            if (target instanceof HTMLElement && target.isConnected) {
                gone.push(...markedIn(removedNodes).map((node) => ({ node, parent: target })));
            }
        }
        const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        const wanted = scrollTop;
        root.style.minHeight = "";
        const left = new Map(gone.map(({ node }) => [node, places.get(node.dataset.flow ?? "")]));
        const stood = new Map([...left].map(([node, place]) => [node, drawnAt(place)]));
        const before = settle(arrived);
        // A list scrolled to its end would drop by the height it lost, so the page keeps that room and gives it back.
        const lost = wanted - scroller.scrollTop;
        const atEnd = scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 1;
        if (!still && atEnd && lost > 1) {
            held = root.offsetHeight;
            hold.jump({ room: lost });
            scroller.scrollTop = wanted;
            hold.to({ room: 0 });
        }
        // The browser replays the entrance of everything inside a node that React moves.
        for (const node of arrived) {
            const same = node instanceof HTMLElement && before.get(node.dataset.flow ?? "")?.node === node;
            for (const entrance of same && node.isConnected ? node.getAnimations({ subtree: true }) : []) {
                if (entrance instanceof CSSAnimation && Number.isFinite(entrance.effect?.getComputedTiming().endTime)) {
                    entrance.finish();
                }
            }
        }
        if (!still) {
            const seenAt = sight();
            // All copies go in first and are measured after, so that a filtered list lays out once.
            const copies = gone.flatMap(({ node, parent }) => {
                const place = left.get(node);
                const at = stood.get(node) ?? { x: 0, y: 0 };
                const over = place?.node === node && !node.isConnected && !places.has(node.dataset.flow ?? "");
                const copy = over && seenAt(at.y, place.height) ? stay(place, parent) : null;
                return copy ? [{ at, copy }] : [];
            });
            for (const { at, copy, origin } of copies.map((each) => ({ ...each, origin: offsetIn(root, each.copy) }))) {
                copy.style.left = `${at.x - origin.x}px`;
                copy.style.top = `${at.y - origin.y}px`;
                leaving.add(copy);
                fade(copy, [{ opacity: 1 }, { opacity: 0 }], "--duration-app-press").addEventListener("finish", () => {
                    leaving.delete(copy);
                    copy.remove();
                });
            }
            for (const node of arrived) {
                if (node instanceof HTMLElement && node.isConnected && !before.has(node.dataset.flow ?? "")) {
                    const arrival = fade(node, [{ opacity: 0 }, { opacity: 1 }], "--duration-app-dissolve", 120);
                    arrival.addEventListener("finish", () => arrival.cancel());
                }
            }
        }
        changes.takeRecords();
    });
    changes.observe(root, { characterData: true, childList: true, subtree: true });
    const sizes = new ResizeObserver(() => settle(null));
    sizes.observe(root);
    scroller.addEventListener(
        "scroll",
        () => {
            ({ scrollTop } = scroller);
        },
        { passive: true, signal: events.signal }
    );
    settle(null);
    return () => {
        events.abort();
        changes.disconnect();
        sizes.disconnect();
        hold.stop();
        for (const { node, spring } of places.values()) {
            spring.stop();
            Object.assign(node.style, { transition: "", translate: "" });
        }
        for (const copy of leaving) {
            copy.remove();
        }
    };
}
