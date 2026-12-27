import { NEARLY_GONE, dissolve, forget, opacityOf } from "@/lib/dissolve";
import { createSpring } from "@/lib/spring";

import "./flow-motion.css";

/** Layout place on the page, and size. */
interface Box {
    height: number;
    left: number;
    top: number;
    width: number;
}

interface Point {
    x: number;
    y: number;
}

interface Item extends Box {
    /** Where layout puts it, from the item around it or from the region. */
    at: Point;
    group: Element | null;
    /** Where it is drawn now, in the same coordinates. */
    painted: Point;
    spring: ReturnType<typeof createSpring<"x" | "y">>;
}

/** How far an item moved sideways. One that only grew, from its start, its middle or its end, has not moved. */
function shiftOf(moved: number, grown: number) {
    return [moved + grown / 2, moved + grown].reduce(
        (least, each) => (Math.abs(each) < Math.abs(least) ? each : least),
        moved
    );
}

const same = (one: Point, other: Point) => one.x === other.x && one.y === other.y;

/** How long something new waits, in ms, for what still travels across its place. */
const GAP_OPENS = 120;

/** Copies of what is on its way out, and how much of what is inside each was on screen. */
const leaving = new Map<Element, number>();

/** Fades out a copy from the opacity it has, and removes it. `inside` are the originals that hold what it shows. */
export function depart(copy: HTMLElement, inside: readonly Element[] = []) {
    leaving.set(copy, inside.length > 0 ? Math.max(...inside.map(opacityOf)) : 1);
    dissolve(copy, {
        from: Number(copy.style.opacity || 1),
        onEnd: () => {
            leaving.delete(copy);
            (copy.closest("[data-flow-hold]") ?? copy).remove();
        },
        to: 0,
    });
}

/** How long, in ms, until what leaves is nearly gone and what stays has mostly moved. */
const clearsIn = () =>
    NEARLY_GONE * (leaving.size > 0 ? Math.max(...[...leaving].map(([copy, shown]) => shown * opacityOf(copy))) : 1);

/** Fades in what has just come on screen, once there is room for it. */
export function arrive(node: HTMLElement, blocked = false) {
    if (opacityOf(node) === 1) {
        // It may have come and gone before, and would count as already here.
        forget(node);
    }
    dissolve(node, { delay: blocked ? GAP_OPENS : clearsIn(), from: 0, to: 1 });
}

/** Strict mode attaches a step twice, and its entrances must not wait twice. */
const held = new WeakSet<Animation>();

/** The same wait for something with an entrance of its own. */
function holdEntrance(node: HTMLElement) {
    for (const entrance of node.getAnimations({ subtree: true })) {
        if (entrance.effect && !held.has(entrance)) {
            held.add(entrance);
            entrance.effect.updateTiming({ delay: Number(entrance.effect.getTiming().delay) + clearsIn() });
        }
    }
}

/** A copy that shows as much of everything as the original does right now. */
export function copyShown(node: HTMLElement) {
    const faint = new Map<HTMLElement, number>();
    // The browser forgets a CSS entrance once the node is out of the page. A fade of ours stays readable.
    const entrances = node.isConnected ? node.getAnimations({ subtree: true }) : [];
    for (const { effect } of entrances) {
        if (effect instanceof KeyframeEffect && effect.target instanceof HTMLElement && !effect.pseudoElement) {
            faint.set(effect.target, Number(getComputedStyle(effect.target).opacity));
        }
    }
    for (const each of [node, ...node.querySelectorAll<HTMLElement>("[data-fading]")]) {
        if (opacityOf(each) < 1) {
            faint.set(each, opacityOf(each));
        }
    }
    const kept = [...faint].map(([each]) => [each, each.style.opacity] as const);
    for (const [each, opacity] of faint) {
        each.style.opacity = String(opacity);
    }
    const copy = node.cloneNode(true);
    for (const [each, opacity] of kept) {
        each.style.opacity = opacity;
    }
    return copy;
}

const GROUP = "[data-flow-group], form";
const SETTLED_MS = 100;

/** What a step left on screen: a copy of itself, its height, and where its `[data-flow-key]` items were. */
interface Left {
    box: Box;
    copy: Node | undefined;
    height: number;
    inside: readonly Element[];
    places: ReadonlyMap<string, Point>;
}
interface Step extends Left {
    before: Left | undefined;
    region: HTMLElement | undefined;
}
/**
 * For a change of layout something else animates. Call `settle` in the old layout, so that what arrived or left in
 * the same commit still glides, and `rebase` in the new one, so that nothing here glides because of the layout.
 */
interface Flow {
    rebase: () => void;
    settle: () => void;
}
const live = new Map<HTMLElement, Flow>();
const marks = new Map<string, { at: number; height: number; y: number }>();
const steps = new Map<string, Step>();

/** Layout position on the page. Unlike a client rect it ignores the translate a running glide has set. */
function placeOf(node: HTMLElement) {
    let left = 0;
    let top = 0;
    for (let at: Element | null = node; at instanceof HTMLElement; at = at.offsetParent) {
        left += at.offsetLeft + (at === node ? 0 : at.clientLeft);
        top += at.offsetTop + (at === node ? 0 : at.clientTop);
    }
    return { left, top };
}

const relative = (place: { left: number; top: number }, origin: { left: number; top: number }): Point => ({
    x: place.left - origin.left,
    y: place.top - origin.top,
});

const isDrawn = (node: HTMLElement) => node.getClientRects().length > 0;

const sizeOf = (node: HTMLElement) => ({ height: node.offsetHeight, width: node.offsetWidth });

function itemsOf(region: HTMLElement) {
    const groups = [region, ...region.querySelectorAll<HTMLElement>(GROUP)].filter(
        // A region inside this one moves its own.
        (group) =>
            ![...live.keys()].some((other) => other !== region && region.contains(other) && other.contains(group))
    );
    return groups.flatMap((group) =>
        [...group.children].filter(
            (child): child is HTMLElement =>
                child instanceof HTMLElement && child.offsetHeight > 0 && child.dataset.flowOut === undefined
        )
    );
}

/** A row only keeps its columns inside a table of its own. */
function copyOf(node: HTMLElement, group: Element | null) {
    const copy = copyShown(node);
    const table = group?.closest("table");
    if (!(node instanceof HTMLTableRowElement && copy instanceof HTMLTableRowElement && group && table)) {
        return copy;
    }
    const widths = [...(table.rows[0]?.cells ?? [])].map((cell) => cell.offsetWidth);
    for (const [index, cell] of [...copy.cells].entries()) {
        cell.style.width = `${widths[index] ?? 0}px`;
    }
    const alone = document.createElement("table");
    const body = alone.createTBody();
    alone.className = table.className;
    body.className = group.className;
    body.append(copy);
    return alone;
}

/** Makes a copy something that is only looked at. */
export function still(copy: HTMLElement) {
    for (const named of [copy, ...copy.querySelectorAll<HTMLElement>("[id], [name], [data-flow-in]")]) {
        // A copied radio would take the choice from the real one through its shared name.
        named.removeAttribute("id");
        named.removeAttribute("name");
        delete named.dataset.flowIn;
    }
    // By its autocomplete too: a password someone chose to see sits in a text field.
    for (const secret of copy.querySelectorAll<HTMLInputElement>(
        "input[type='password'], input[autocomplete$='password']"
    )) {
        const { length } = secret.value;
        secret.type = "password";
        secret.removeAttribute("value");
        // As many dots as before, and nothing behind them.
        secret.value = "x".repeat(length);
    }
    copy.inert = true;
    copy.setAttribute("aria-hidden", "true");
    copy.dataset.still = "";
}

/** Draws the copy where the original was, and fades it out. */
function leave(
    region: HTMLElement,
    copy: Node,
    box: Box,
    { group = null, inside }: { group?: Element | null; inside?: readonly Element[] } = {}
) {
    if (!(copy instanceof HTMLElement) || !box.height) {
        return;
    }
    still(copy);
    const origin = placeOf(region);
    copy.dataset.flowOut = "";
    // Beside the region it is out of anything around it that was still fading in.
    for (let around = group; around && region.contains(around); around = around.parentElement) {
        copy.style.opacity = String(Number(copy.style.opacity || 1) * opacityOf(around));
    }
    Object.assign(copy.style, {
        height: `${box.height}px`,
        left: `${region.offsetLeft + box.left - origin.left - region.scrollLeft}px`,
        maxHeight: "",
        minHeight: "",
        top: `${region.offsetTop + box.top - origin.top - region.scrollTop}px`,
        translate: "",
        // The size was rounded, and in a box a hair too narrow the text would wrap.
        width: `${box.width + 1}px`,
    });
    // Beside the region, not in it: there it would count for the region's own first and last child rules.
    region.after(copy);
    depart(copy, inside);
}

/**
 * Keeps a block of content from jumping when something in it arrives, leaves or changes size. Its children, and
 * those of any form or `[data-flow-group]` inside, glide to where layout put them. The block eases to its new
 * height, so what comes after it follows. Layout is final at once: focus, clicks and scroll targets never wait.
 */
export function flowMotion(region: HTMLElement | null) {
    return region ? flow(region).stop : undefined;
}

/** The same for the inside of a dialog or a list with a height of its own: `popupMotion` or the page sizes that. */
export function flowInside(region: HTMLElement | null) {
    return region ? flow(region, undefined, false).stop : undefined;
}

/**
 * For a block each step mounts again. It takes over the height of the step before it, `[data-flow-key]` items both
 * steps have travel from where they were, and the rest of the old step dissolves into the rest of the new one.
 */
export function flowMotionFrom(name: string) {
    return (region: HTMLElement | null) => {
        if (!region) {
            return;
        }
        const known = steps.get(name);
        // Strict mode attaches the same step twice, and that is not a change of step.
        const before = known?.region === region ? known.before : known;
        const { left, stop } = flow(region, before);
        steps.delete(name);
        return () => {
            const last: Step = { ...left(), before, region };
            steps.set(name, last);
            // The next step mounts in the same commit. After it, what was typed into this one must not stay in memory.
            setTimeout(() => {
                if (steps.get(name) === last) {
                    steps.delete(name);
                }
                Object.assign(last, { before: undefined, copy: undefined, inside: [], region: undefined });
            }, 0);
            stop();
        };
    };
}

export function flowsIn(box: HTMLElement) {
    return [...live].flatMap(([region, each]) => (box.contains(region) ? [each] : []));
}

function flow(region: HTMLElement, before?: Left, sized = true) {
    const mounted = performance.now();
    const items = new Map<HTMLElement, Item>();
    let natural = region.offsetHeight;
    let shown = natural;
    const free = () => {
        region.style.minHeight = "";
        region.style.maxHeight = "";
    };
    const size = createSpring({ height: natural }, "settle", ({ height }) => {
        shown = height;
        if (height === natural) {
            free();
            return;
        }
        // Both limits, because a flex item ignores a plain height.
        region.style.minHeight = `${height}px`;
        region.style.maxHeight = `${height}px`;
    });

    const track = (node: HTMLElement, at: Point, place: { left: number; top: number }) => {
        const item: Item = {
            ...place,
            at,
            ...sizeOf(node),
            group: node.parentElement,
            painted: at,
            spring: createSpring(at, "settle", ({ x, y }) => {
                item.painted = { x, y };
                node.style.translate = same(item.painted, item.at) ? "" : `${x - item.at.x}px ${y - item.at.y}px`;
            }),
        };
        items.set(node, item);
    };

    /** The box of something still on its way, where it is drawn. */
    const drawnBox = (item: Item): Box => {
        const around = item.group?.closest<HTMLElement>("[data-flow-item]");
        const outer = around ? items.get(around) : undefined;
        const { left, top } = outer ? drawnBox(outer) : { left: 0, top: 0 };
        return {
            height: item.height,
            left: item.left + item.painted.x - item.at.x + left - (outer?.left ?? 0),
            top: item.top + item.painted.y - item.at.y + top - (outer?.top ?? 0),
            width: item.width,
        };
    };

    // What CSS hides measures nothing, and must not grow out of nothing when it comes back.
    let visible = isDrawn(region);
    const settle = (changed: boolean) => {
        const wasVisible = visible;
        visible = isDrawn(region);
        const glide = changed && visible && wasVisible;
        const { minHeight } = region.style;
        const { maxHeight } = region.style;
        free();
        const height = region.offsetHeight;
        const origin = placeOf(region);
        const present = new Set(itemsOf(region));
        const places = new Map([...present].map((node) => [node, placeOf(node)] as const));
        region.style.minHeight = minHeight;
        region.style.maxHeight = maxHeight;

        const gone = [...items].filter(([node]) => !present.has(node));
        const arrived = [...present].filter((node) => !items.has(node));
        const above = region.getBoundingClientRect().top - origin.top;
        const inView = (top: number, tall: number) => top + above < window.innerHeight && top + above + tall > 0;

        const lastDrawn = new Map(gone.map(([node, item]) => [node, drawnBox(item)]));
        for (const [node, item] of gone) {
            items.delete(node);
            item.spring.stop();
            node.style.translate = "";
            const inside = gone.some(([other]) => other !== node && other.contains(node));
            if (glide && !inside && !node.isConnected && inView(item.top, item.height)) {
                leave(region, copyOf(node, item.group), lastDrawn.get(node) ?? item, { group: item.group });
            }
        }
        const fresh: HTMLElement[] = [];
        const travelling: HTMLElement[] = [];
        const carried = new Map<Element, number>();
        for (const [node, place] of places) {
            const around = node.parentElement?.closest<HTMLElement>("[data-flow-item]");
            const outer = around && region.contains(around) ? places.get(around) : undefined;
            const at = relative(place, outer ?? origin);
            const item = items.get(node);
            if (!item) {
                node.dataset.flowItem = "";
                track(node, at, place);
                if (glide && !arrived.some((other) => other !== node && other.contains(node))) {
                    fresh.push(node);
                }
                continue;
            }
            const { height: tall, width } = sizeOf(node);
            // What grew around an item towards the start carried it along, and it glides for that as well.
            const across = at.x - item.at.x + ((around && carried.get(around)) ?? 0);
            const ends = across !== 0 && getComputedStyle(node).textAlign === "end";
            const shift = ends ? across + width - item.width : shiftOf(across, width - item.width);
            carried.set(node, across - shift);
            const down = at.y - item.at.y;
            const centered = Math.abs(down + (tall - item.height) / 2) <= 1;
            const painted = {
                x: at.x + item.painted.x - item.at.x - shift,
                y: centered ? at.y + item.painted.y - item.at.y : item.painted.y,
            };
            const moved = shift !== 0 || !same(at, item.at);
            const seen = inView(place.top, tall) || inView(item.top, item.height);
            Object.assign(item, place, { at, height: tall, width });
            if (!moved) {
                continue;
            }
            if (glide && seen && !same(painted, at)) {
                if (same(painted, item.painted)) {
                    node.style.translate = `${painted.x - at.x}px ${painted.y - at.y}px`;
                } else {
                    // Its own growth moved the place it is counted from.
                    item.spring.jump(painted);
                }
                item.spring.to(at);
                travelling.push(node);
            } else {
                item.spring.jump(at);
            }
        }
        const paths = travelling.map((node) => {
            const from = drawn(node).y;
            const to = placeOf(node).top - origin.top;
            return { bottom: Math.max(from, to) + node.offsetHeight, top: Math.min(from, to) };
        });
        for (const node of fresh) {
            const top = placeOf(node).top - origin.top;
            const crossed = ({ bottom, top: start }: (typeof paths)[number]) =>
                top < bottom && start < top + node.offsetHeight;
            arrive(node, paths.some(crossed));
        }
        if (!sized || height === natural) {
            return;
        }
        natural = height;
        if (glide) {
            region.style.minHeight = `${shown}px`;
            region.style.maxHeight = `${shown}px`;
            size.to({ height });
        } else {
            size.jump({ height });
        }
    };

    const rebase = () => {
        free();
        natural = region.offsetHeight;
        size.jump({ height: natural });
        const origin = placeOf(region);
        for (const [node, item] of items) {
            const place = placeOf(node);
            const around = node.parentElement?.closest<HTMLElement>("[data-flow-item]");
            const at = relative(place, around && region.contains(around) ? placeOf(around) : origin);
            const drawnAt = { x: at.x + item.painted.x - item.at.x, y: at.y + item.painted.y - item.at.y };
            Object.assign(item, place, { at, ...sizeOf(node) });
            item.spring.jump(drawnAt);
            item.spring.to(at);
        }
    };

    /** Where an item is drawn, counted from the region, also when it sits inside another item. */
    const drawn = (node: HTMLElement): Point => {
        const around = node.parentElement?.closest<HTMLElement>("[data-flow-item]");
        const outer = around && region.contains(around) ? drawn(around) : { x: 0, y: 0 };
        const { x, y } = items.get(node)?.painted ?? { x: 0, y: 0 };
        return { x: x + outer.x, y: y + outer.y };
    };

    settle(false);
    if (before) {
        const stays = (node: Element) => {
            const key = node instanceof HTMLElement ? node.dataset.flowKey : undefined;
            return key !== undefined && before.places.has(key);
        };
        const kept = new Set([...items.keys()].filter(stays));
        if (before.copy instanceof HTMLElement) {
            const keys = new Set([...kept].map((node) => node.dataset.flowKey));
            for (const node of before.copy.querySelectorAll<HTMLElement>("[data-flow-key]")) {
                if (keys.has(node.dataset.flowKey)) {
                    node.style.visibility = "hidden";
                }
            }
            before.copy.style.background = "none";
            before.copy.style.borderColor = "transparent";
            leave(region, before.copy, before.box, { inside: before.inside });
        }
        for (const [node, item] of items) {
            const place = kept.has(node) ? before.places.get(node.dataset.flowKey ?? "") : undefined;
            const now = drawn(node);
            if (place && !same(place, now)) {
                item.spring.jump({ x: item.at.x + place.x - now.x, y: item.at.y + place.y - now.y });
                item.spring.to(item.at);
            }
            const whole = ![...kept].some((other) => node.contains(other) || other.contains(node));
            const inside = [...items.keys()].some(
                (other) => other !== node && other.contains(node) && ![...kept].some((it) => other.contains(it))
            );
            if (whole && !inside) {
                if (getComputedStyle(node).animationName === "none") {
                    arrive(node);
                } else {
                    holdEntrance(node);
                }
            }
        }
        if (before.height !== natural) {
            size.jump({ height: before.height });
            size.to({ height: natural });
        }
    }
    const change = () => settle(performance.now() - mounted > SETTLED_MS);
    live.set(region, { rebase, settle: change });
    const changes = new MutationObserver(change);
    // React mirrors a field's text to its value attribute, and a field as wide as its text pushes what follows it.
    const attributeFilter = ["hidden", "value"];
    changes.observe(region, { attributeFilter, characterData: true, childList: true, subtree: true });
    // A window resize, a late image or a disclosure with its own transition moves things without a mutation.
    const sizes = new ResizeObserver(() => {
        if (shown === natural && ![...items.values()].some((item) => !same(item.painted, item.at))) {
            settle(false);
        }
    });
    sizes.observe(region);
    return {
        left: () => ({
            box: { ...placeOf(region), height: natural, width: region.offsetWidth },
            copy: copyShown(region),
            height: shown,
            inside: [...items.keys()],
            places: new Map([...items.keys()].map((node) => [node.dataset.flowKey ?? "", drawn(node)])),
        }),
        stop: () => {
            live.delete(region);
            changes.disconnect();
            sizes.disconnect();
            size.stop();
            free();
            for (const [node, item] of items) {
                item.spring.stop();
                node.style.translate = "";
            }
        },
    };
}

/**
 * The item under a pointer once every glide is over. Aiming a drag at what is painted would swap a row back while it
 * still travels under the pointer.
 */
export function restingUnder<Row extends HTMLElement>(rows: Iterable<Row>, y: number) {
    for (const row of rows) {
        const { height, top } = row.getBoundingClientRect();
        const from = top - (Number.parseFloat(row.style.translate.split(" ")[1] ?? "") || 0);
        if (y >= from && y < from + height) {
            return { half: y < from + height / 2 ? ("top" as const) : ("bottom" as const), row };
        }
    }
    return null;
}

const CURRENT = "[data-on], [aria-current]";

/**
 * The one background behind a list's current row, drawn by its `[data-flow-mark]`. It travels when the current row
 * changes, also when a step mounts the whole list again, and it sticks to its row when only the layout moved.
 */
export function markMotion(name: string) {
    return (list: HTMLElement | null) => {
        const mark = list?.querySelector<HTMLElement>("[data-flow-mark]");
        if (!list || !mark) {
            return;
        }
        const last = marks.get(name);
        let row: HTMLElement | null = null;
        let goal = { height: 0, y: 0 };
        let painted = last && performance.now() - last.at < SETTLED_MS ? last : undefined;
        const spring = createSpring({ height: painted?.height ?? 0, y: painted?.y ?? 0 }, "settle", ({ height, y }) => {
            painted = { at: 0, height, y };
            mark.style.translate = `0 ${y}px`;
            mark.style.height = `${height}px`;
        });
        const align = () => {
            const current = list.querySelector<HTMLElement>(CURRENT);
            mark.hidden = !current?.offsetHeight;
            if (!current || mark.hidden) {
                row = null;
                return;
            }
            const next = { height: current.offsetHeight, y: placeOf(current).top - placeOf(list).top };
            const travels = painted && current !== row;
            if (!travels && current === row && next.y === goal.y && next.height === goal.height) {
                return;
            }
            goal = next;
            row = current;
            if (travels) {
                spring.to(next);
            } else {
                spring.jump(next);
            }
        };
        align();
        const changes = new MutationObserver(align);
        changes.observe(list, { attributeFilter: ["aria-current", "data-on"], childList: true, subtree: true });
        const sizes = new ResizeObserver(align);
        sizes.observe(list);
        return () => {
            changes.disconnect();
            sizes.disconnect();
            spring.stop();
            if (painted) {
                marks.set(name, { ...painted, at: performance.now() });
            }
        };
    };
}
