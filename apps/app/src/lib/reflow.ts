import { createSpring } from "./spring";

const MARK = "[data-flow]";

interface Point {
    x: number;
    y: number;
}

interface Place {
    /** The empty share of the row's progress bar, as in `--progress-gap`. */
    bar: string;
    /** The nearest marked ancestor, which carries this element along when it travels. */
    carrier: Place | undefined;
    /** Kept for its copy: by the time a row is hidden, its own style already says "none". */
    display: string;
    height: number;
    node: HTMLElement;
    /** Where layout puts it, and where it is drawn, both from its carrier's corner. */
    drawn: Point;
    rest: Point;
    spring: ReturnType<typeof createSpring<"x" | "y">>;
    width: number;
}

const barIn = (node: Element) => node.querySelector<HTMLElement>('[data-slot="progress-indicator"]');

const markedIn = (nodes: NodeList) =>
    [...nodes].filter((node): node is HTMLElement => node instanceof HTMLElement && node.matches(MARK));

function drawnAt(place: Place | undefined): Point {
    if (!place) {
        return { x: 0, y: 0 };
    }
    const from = drawnAt(place.carrier);
    return { x: from.x + place.drawn.x, y: from.y + place.drawn.y };
}

/** How far from its resting place an element is drawn right now, with everything that carries it. */
function travelled(place: Place | undefined): Point {
    if (!place) {
        return { x: 0, y: 0 };
    }
    const { x, y } = travelled(place.carrier);
    return { x: x + place.drawn.x - place.rest.x, y: y + place.drawn.y - place.rest.y };
}

function shift({ drawn, node, rest }: Place) {
    const x = drawn.x - rest.x;
    const y = drawn.y - rest.y;
    node.style.translate = x || y ? `${x}px ${y}px` : "";
    // A row's own CSS transition would trail the spring.
    node.style.transition = x || y ? "none" : "";
    if (!x && !y) {
        delete node.dataset.flowOver;
    }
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
function standIn({ display, node }: Place, table: HTMLTableElement | null) {
    const copy = node.cloneNode(true);
    if (!(copy instanceof HTMLElement)) {
        return null;
    }
    copy.style.display = display;
    // A table row laid out as a grid or a flex box sizes its own cells.
    if (display !== "table-row" || !(copy instanceof HTMLTableRowElement)) {
        return copy;
    }
    const model = [...(table?.rows ?? [])].find((row) => row !== node && row.cells.length === copy.cells.length);
    if (!table || !model) {
        return null;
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
    /** Rows a small screen leaves out with CSS. They measure as if they stood in the root's corner. */
    let hidden = new Set<Node>();
    let places = new Map<string, Place>();
    let { scrollTop } = scroller;

    const placeOf = (node: HTMLElement) => {
        const place: Place = {
            bar: "",
            carrier: undefined,
            display: "",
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
        const shown = marked.filter((node) => node.offsetWidth || node.offsetHeight);
        const read = shown.map((node) => ({
            bar: barIn(node)?.style.getPropertyValue("--progress-gap") ?? "",
            display: getComputedStyle(node).display,
            height: node.offsetHeight,
            node,
            offset: offsetIn(root, node),
            width: node.offsetWidth,
        }));
        const fresh = read.filter(
            ({ node }) => (arrived?.has(node) && !before.has(node.dataset.flow ?? "")) || (arrived && hidden.has(node))
        );
        const kept = new Set<Node>(shown);
        hidden = new Set(marked.filter((node) => !kept.has(node) && node.parentElement?.offsetWidth));
        places = new Map();
        const byNode = new Map<Element, { offset: Point; place: Place }>();
        for (const { bar, display, height, node, offset, width } of read) {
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
            Object.assign(place, { bar, carrier: carrier?.place, display, height, rest: next, width });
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
                // Rows crossed on the way, and new ones waiting on it, must not show their amounts through this one.
                const crosses = fresh.some(
                    (each) =>
                        each.node.parentElement === node.parentElement &&
                        each.offset.y < Math.max(from.y, offset.y) + height &&
                        each.offset.y + each.height > Math.min(from.y, offset.y)
                );
                if (rebuilt || arrived?.has(node) || crosses) {
                    node.dataset.flowOver = "";
                }
                shift(place);
            }
            place.spring.to(next);
        }
        for (const { node, spring } of before.values()) {
            if (!byNode.has(node)) {
                spring.stop();
                node.style.translate = "";
            }
        }
        return { before, fresh };
    };

    const style = getComputedStyle(root);
    const fade = (node: HTMLElement, frames: Keyframe[], duration: string, delay = 0) =>
        node.animate(frames, {
            delay,
            duration: Number.parseFloat(style.getPropertyValue(duration)),
            easing: style.getPropertyValue("--ease-app-dissolve").trim() || "ease-out",
            fill: "both",
        });

    /** When React moves a node, the browser replays every entrance inside it and cancels every transition. */
    const resume = (node: HTMLElement, gap: string) => {
        for (const entrance of node.getAnimations({ subtree: true })) {
            const { effect } = entrance;
            const target = effect instanceof KeyframeEffect ? effect.target : null;
            // An amount that changed in this same update is still on its way.
            const changing = target?.parentElement?.querySelector(":scope > .app-money-out");
            if (entrance instanceof CSSAnimation && !changing && Number.isFinite(effect?.getComputedTiming().endTime)) {
                entrance.finish();
            }
        }
        const bar = barIn(node);
        if (bar && gap && gap !== bar.style.getPropertyValue("--progress-gap")) {
            const from = { translate: getComputedStyle(bar).direction === "rtl" ? gap : `-${gap}` };
            bar.animate([from, {}], {
                duration: Number.parseFloat(style.getPropertyValue("--duration-app-dissolve")),
                easing: style.getPropertyValue("--ease-app-dissolve").trim() || "ease-out",
            });
        }
    };

    const copyOf = (place: Place, parent: HTMLElement) => {
        const table = parent.closest("table");
        const copy = standIn(place, place.node instanceof HTMLTableRowElement ? table : null);
        if (!copy) {
            return null;
        }
        copy.inert = true;
        copy.ariaHidden = "true";
        copy.dataset.flowLeaving = "";
        for (const each of [copy, ...copy.querySelectorAll("[id]")]) {
            each.removeAttribute("id");
        }
        // A copy plays no animation, so of an amount that was changing it keeps the one that was on screen.
        for (const each of copy.querySelectorAll<HTMLElement>(".app-money-out + *")) {
            each.style.visibility = "hidden";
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
        return { copy, holder: copy instanceof HTMLTableElement ? (table?.parentElement ?? parent) : parent };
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
        const bars = new Map([...places.values()].map((place) => [place.node, place.bar]));
        const stood = new Map([...places.values()].map((place) => [place.node, drawnAt(place)]));
        const { before, fresh } = settle(arrived);
        for (const { node } of before.values()) {
            if (hidden.has(node) && node.parentElement) {
                gone.push({ node, parent: node.parentElement });
            }
        }
        // A list scrolled to its end would drop by the height it lost, so the page keeps that room and gives it back.
        const lost = wanted - scroller.scrollTop;
        const atEnd = scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 1;
        if (!still && atEnd && lost > 1) {
            held = root.offsetHeight;
            hold.jump({ room: lost });
            scroller.scrollTop = wanted;
            hold.to({ room: 0 });
        }
        for (const node of arrived) {
            const same = node instanceof HTMLElement && before.get(node.dataset.flow ?? "")?.node === node;
            if (same && node.isConnected) {
                resume(node, still ? "" : (bars.get(node) ?? ""));
            }
        }
        if (!still) {
            const seenAt = sight();
            // Every copy is made, then put in, then measured, so that a filtered list lays out once.
            const copies = gone.flatMap(({ node, parent }) => {
                const place = before.get(node.dataset.flow ?? "");
                const at = stood.get(node) ?? { x: 0, y: 0 };
                const over =
                    place?.node === node &&
                    (!node.isConnected || hidden.has(node)) &&
                    !places.has(node.dataset.flow ?? "");
                const made = over && seenAt(at.y, place.height) ? copyOf(place, parent) : null;
                return made ? [{ ...made, at }] : [];
            });
            for (const { copy, holder } of copies) {
                holder.append(copy);
            }
            const origins = copies.map(({ copy, holder }) => {
                const origin = offsetIn(root, copy);
                const carried = travelled(places.get(holder.closest<HTMLElement>(MARK)?.dataset.flow ?? ""));
                return { x: origin.x + carried.x, y: origin.y + carried.y };
            });
            for (const [index, { at, copy }] of copies.entries()) {
                copy.style.left = `${at.x - (origins[index]?.x ?? 0)}px`;
                copy.style.top = `${at.y - (origins[index]?.y ?? 0)}px`;
                leaving.add(copy);
                fade(copy, [{ opacity: 1 }, { opacity: 0 }], "--duration-app-press").addEventListener("finish", () => {
                    leaving.delete(copy);
                    copy.remove();
                });
            }
            for (const { node } of fresh) {
                const arrival = fade(node, [{ opacity: 0 }, { opacity: 1 }], "--duration-app-dissolve", 120);
                arrival.addEventListener("finish", () => arrival.cancel());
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
            delete node.dataset.flowOver;
        }
        for (const copy of leaving) {
            copy.remove();
        }
    };
}
