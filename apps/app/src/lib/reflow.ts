import { NEARLY_GONE, dissolve, followEntrances, forget, holdFades, opacityOf, skipEntrance } from "./dissolve";
import { createSpring } from "./spring";

const MARK = "[data-flow]";
/** How long a new row waits, in ms, for the rows that stood in its place to open a gap. */
const GAP_OPENS = 120;

interface Point {
    x: number;
    y: number;
}

interface Place {
    /** Where the row's bar rests: `--progress-gap` for a progress bar, its width for a meter. */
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

const METER = '[data-slot="meter-indicator"]';
const BAR = `[data-slot="progress-indicator"],${METER}`;
const barIn = (node: Element) => node.querySelector<HTMLElement>(BAR);
/** Our progress bar slides back by its empty share, while the kit's meter is as wide as its value. */
const glidesBy = (bar: Element) => (bar.matches(METER) ? "width" : "translate");
const restOf = (bar: HTMLElement | null) =>
    bar?.style.getPropertyValue(glidesBy(bar) === "width" ? "width" : "--progress-gap") ?? "";

const now = () => Number(document.timeline.currentTime);

const keyOf = (node: HTMLElement) => node.dataset.flow ?? "";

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

interface Gone {
    node: HTMLElement;
    parent: HTMLElement;
}

interface Box {
    height: number;
    node: HTMLElement;
    offset: Point;
    width: number;
}

const overlap = (a: Box, b: Box) =>
    a.node.parentElement === b.node.parentElement &&
    a.offset.x < b.offset.x + b.width &&
    a.offset.x + a.width > b.offset.x &&
    a.offset.y < b.offset.y + b.height &&
    a.offset.y + a.height > b.offset.y;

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

const measure = (root: HTMLElement, node: HTMLElement) => ({
    bar: restOf(barIn(node)),
    display: getComputedStyle(node).display,
    height: node.offsetHeight,
    node,
    offset: offsetIn(root, node),
    // Whole pixels would cut the last word of a copy onto a second line.
    width: node.getBoundingClientRect().width,
});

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
    holdFades(node, copy);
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
    /** Copies of removed rows by key, and where they stand from the corner of the element that carries them. */
    const leaving = new Map<string, { at: Point; carrier: Place | undefined; copy: HTMLElement }>();
    /** Rows a small screen leaves out with CSS. They measure as if they stood in the root's corner. */
    let hidden = new Set<HTMLElement>();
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
        const fading = new Map(
            [...leaving].map(([key, { at, carrier }]) => {
                const base = drawnAt(carrier);
                return [key, { x: base.x + at.x, y: base.y + at.y }] as const;
            })
        );
        const seenAt = sight();
        const marked = [...root.querySelectorAll<HTMLElement>(MARK)].filter(
            (node) => !node.closest("[data-flow-leaving]")
        );
        // Reads first, then writes, so a long list lays out once.
        const shown = marked.filter((node) => node.offsetWidth || node.offsetHeight);
        const read = shown.map((node) => measure(root, node));
        const fresh = read.filter(
            ({ node }) => (arrived?.has(node) && !before.has(keyOf(node))) || (arrived && hidden.has(node))
        );
        const kept = new Set<Node>(shown);
        hidden = new Set(marked.filter((node) => !kept.has(node) && node.parentElement?.offsetWidth));
        const moving: Box[] = [];
        places = new Map();
        const byNode = new Map<Element, { offset: Point; place: Place }>();
        for (const { bar, display, height, node, offset, width } of read) {
            const key = keyOf(node);
            const holder = node.parentElement?.closest(MARK);
            const carrier = holder ? byNode.get(holder) : undefined;
            const same = seen.get(node);
            const former = same ? undefined : before.get(key);
            // A row React rebuilt in another group is the same row to a person, so it leaves from its old place.
            const rebuilt = former && [...(arrived ?? [])].some((each) => each.contains(node));
            // One that comes back while its copy still fades takes over from the copy.
            const from = same?.at ?? (rebuilt ? drawnAt(former) : fading.get(key));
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
                const path = {
                    height: height + Math.abs(from.y - offset.y),
                    node,
                    offset: { x: Math.min(from.x, offset.x), y: Math.min(from.y, offset.y) },
                    width: width + Math.abs(from.x - offset.x),
                };
                const crosses = fresh.some((each) => overlap(each, path));
                if (rebuilt || arrived?.has(node) || crosses) {
                    node.dataset.flowOver = "";
                }
                if (same) {
                    moving.push({ height, node, offset: from, width });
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
        return { before, fresh, moving };
    };

    const style = getComputedStyle(root);

    /** The last glide of each progress bar. The browser drops a transition when React moves the row around it. */
    const glides = new WeakMap<Element, { at: number; frames: Keyframe[]; timing: KeyframeAnimationOptions }>();
    root.addEventListener(
        "transitionrun",
        ({ propertyName, target }) => {
            if (!(target instanceof HTMLElement) || !target.matches(BAR) || propertyName !== glidesBy(target)) {
                return;
            }
            const run = target.getAnimations().find((each) => each instanceof CSSTransition);
            if (run?.effect instanceof KeyframeEffect) {
                const { duration, easing } = run.effect.getTiming();
                glides.set(target, {
                    at: now() - Number(run.currentTime),
                    frames: run.effect.getKeyframes().map((frame) => ({ [propertyName]: String(frame[propertyName]) })),
                    timing: { duration: Number(duration), easing },
                });
            }
        },
        { signal: events.signal }
    );

    /** Where a bar was drawn before its row moved, if it was still on its way. */
    const midway = (bar: HTMLElement) => {
        const glide = glides.get(bar);
        const passed = glide ? now() - glide.at : 0;
        if (!glide || passed >= Number(glide.timing.duration)) {
            return undefined;
        }
        const replay = bar.animate(glide.frames, glide.timing);
        replay.currentTime = passed;
        const drawn = getComputedStyle(bar)[glidesBy(bar)];
        replay.cancel();
        return drawn;
    };

    /** When React moves a node, the browser replays every entrance inside it and cancels every transition. */
    const resume = (node: HTMLElement, rest: string) => {
        skipEntrance(node);
        const bar = barIn(node);
        if (!bar || !rest) {
            return;
        }
        const property = glidesBy(bar);
        const sign = property === "width" || getComputedStyle(bar).direction === "rtl" ? "" : "-";
        const target = restOf(bar);
        const from = midway(bar) ?? (rest === target ? undefined : `${sign}${rest}`);
        if (from !== undefined) {
            const timing = {
                duration: Number.parseFloat(style.getPropertyValue("--duration-app-dissolve")),
                easing: style.getPropertyValue("--ease-app-dissolve").trim() || "ease-out",
            };
            bar.animate([{ [property]: from }, {}], timing);
            const frames = [{ [property]: from }, { [property]: `${sign}${target}` }];
            glides.set(bar, { at: now(), frames, timing });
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
        for (const each of copy.querySelectorAll<HTMLElement>(MARK)) {
            // A row that moved on to another group is already travelling there.
            each.style.visibility = places.has(keyOf(each)) ? "hidden" : "";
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

    const leave = (gone: Gone[], before: Map<string, Place>, stood: Map<HTMLElement, Point>) => {
        const seenAt = sight();
        // Every copy is made, then put in, then measured, so that a filtered list lays out once.
        const copies = gone.flatMap(({ node, parent }) => {
            const place = before.get(keyOf(node));
            const at = stood.get(node) ?? { x: 0, y: 0 };
            const over = place?.node === node && (!node.isConnected || hidden.has(node)) && !places.has(keyOf(node));
            // A row that never got to show, or barely, has nothing to fade.
            const from = opacityOf(node);
            const made = over && from > 0.02 && seenAt(at.y, place.height) ? copyOf(place, parent) : null;
            return made ? [{ ...made, at, from, key: keyOf(node) }] : [];
        });
        for (const { copy, holder } of copies) {
            holder.append(copy);
        }
        const placed = copies.map(({ holder, ...each }) => {
            const origin = offsetIn(root, each.copy);
            const carrier = places.get(holder.closest<HTMLElement>(MARK)?.dataset.flow ?? "");
            const carried = travelled(carrier);
            return { ...each, carrier, origin: { x: origin.x + carried.x, y: origin.y + carried.y } };
        });
        for (const { at, carrier, copy, from, key, origin } of placed) {
            const base = drawnAt(carrier);
            copy.style.left = `${at.x - origin.x}px`;
            copy.style.top = `${at.y - origin.y}px`;
            leaving.get(key)?.copy.remove();
            leaving.set(key, { at: { x: at.x - base.x, y: at.y - base.y }, carrier, copy });
            dissolve(copy, {
                from,
                onEnd: () => {
                    copy.remove();
                    if (leaving.get(key)?.copy === copy) {
                        leaving.delete(key);
                    }
                },
                to: 0,
            });
        }
        for (const node of hidden) {
            forget(node);
        }
    };

    const arrive = (fresh: Box[], moving: Box[]) => {
        const strongest = Math.max(0, ...[...leaving.values()].map(({ copy }) => opacityOf(copy)));
        for (const box of fresh) {
            const { node } = box;
            const key = keyOf(node);
            const copy = leaving.get(key)?.copy;
            const blocked = moving.some((each) => overlap(each, box));
            const wait = blocked ? GAP_OPENS : NEARLY_GONE * strongest;
            skipEntrance(node);
            dissolve(node, { delay: copy ? 0 : wait, from: copy ? opacityOf(copy) : 0, to: 1 });
            copy?.remove();
            leaving.delete(key);
        }
    };

    const changes = new MutationObserver((records) => {
        const arrived = new Set<Node>();
        const gone: Gone[] = [];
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
        const { before, fresh, moving } = settle(arrived);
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
            const same = node instanceof HTMLElement && before.get(keyOf(node))?.node === node;
            if (same && node.isConnected) {
                resume(node, still ? "" : (bars.get(node) ?? ""));
            }
        }
        if (!still) {
            leave(gone, before, stood);
            arrive(fresh, moving);
            for (const node of arrived) {
                const former = node instanceof HTMLElement ? before.get(keyOf(node))?.node : undefined;
                if (former && former !== node && node instanceof HTMLElement && node.isConnected) {
                    skipEntrance(node);
                    dissolve(node, { from: opacityOf(former), to: 1 });
                }
            }
        }
        followEntrances(root, MARK);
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
    followEntrances(root, MARK);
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
        for (const { copy } of leaving.values()) {
            copy.remove();
        }
    };
}
