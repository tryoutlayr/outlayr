import { setSpringClock } from "../spring";

// Eight floating views took 18.4 ms per scroll frame at 4x CPU. Four left room to paint.
const MAX_VIEWS = 4;
const MARKER = "outlayr:glass-compiling";
const REDUCE = "(prefers-reduced-motion: reduce), (prefers-reduced-transparency: reduce)";

type Mount = NonNullable<ReturnType<typeof import("./renderer").startGlass>>["mount"];
const watched = new WeakSet<HTMLElement>();
let observer: IntersectionObserver | undefined;
let reduce: MediaQueryList | undefined;
const visible = new Set<HTMLElement>();
const resting = new WeakSet<HTMLElement>();
const mounted = new Map<HTMLElement, NonNullable<ReturnType<Mount>>>();
let loading: Promise<void> | undefined;
let mount: Mount | undefined;

/**
 * Chrome and Edge have frozen linking the shaders on Windows 10 (upstream #182). On Linux, Chrome compiles them in the
 * process that draws every window, and on Mesa the first glass stopped them all for over 20 s. A user agent that names
 * Android says Linux too and stays on.
 */
export function glassFreezes(agent: string) {
    return /Windows/iu.test(agent) || (/Linux/iu.test(agent) && !/Android/iu.test(agent));
}

export function repaintGlass(element: HTMLElement, speed = 0) {
    mounted.get(element)?.move(speed);
}

function clearMarker() {
    try {
        sessionStorage.removeItem(MARKER);
    } catch {
        // Storage can be revoked between starting the program and drawing its first frame.
    }
    window.removeEventListener("pagehide", clearMarker);
}

function afterPaint() {
    return new Promise<void>((resolve) => {
        requestAnimationFrame(() => {
            requestAnimationFrame(() => {
                if ("requestIdleCallback" in window) {
                    requestIdleCallback(() => resolve());
                } else {
                    setTimeout(resolve, 0);
                }
            });
        });
    });
}

function fill() {
    const order: HTMLElement[] = [];
    const spare: HTMLElement[] = [];
    for (const element of visible) {
        if (resting.has(element)) {
            spare.push(element);
        } else if (element.closest("[data-base-ui-portal], [popover]")) {
            // Every Base UI overlay is portaled, and a UI SDK popup carries `popover`. `data-open` would also match an
            // open accordion.
            order.unshift(element);
        } else {
            order.push(element);
        }
    }
    const slots = reduce?.matches ? [] : [...order, ...spare].slice(0, MAX_VIEWS);
    for (const [element, view] of mounted) {
        if (!slots.includes(element)) {
            view.remove();
            mounted.delete(element);
        }
    }
    if (!visible.size || reduce?.matches) {
        return;
    }
    if (!mount) {
        loading ??= load();
        return;
    }
    for (const element of slots) {
        if (!mounted.has(element)) {
            const view = mount(element);
            if (view) {
                mounted.set(element, view);
            }
        }
    }
}

/** A lens kept ready while it is hidden gives its slot up to any view on screen. */
export function restGlass(element: HTMLElement, rests: boolean) {
    if (rests === resting.has(element)) {
        return;
    }
    if (rests) {
        resting.add(element);
    } else {
        resting.delete(element);
    }
    fill();
}

async function load() {
    try {
        if (sessionStorage.getItem(MARKER)) {
            clearMarker();
            return;
        }
        if (glassFreezes(navigator.userAgent) && localStorage.getItem("outlayr:glass-force") !== "1") {
            return;
        }
        await afterPaint();
        if (!visible.size || reduce?.matches) {
            loading = undefined;
            return;
        }
        const { startGlass } = await import("./renderer");
        if (!visible.size || reduce?.matches) {
            loading = undefined;
            return;
        }
        sessionStorage.setItem(MARKER, "1");
        window.addEventListener("pagehide", clearMarker);
        const renderer = startGlass(clearMarker);
        if (!renderer) {
            clearMarker();
            return;
        }
        setSpringClock(renderer.drive);
        ({ mount } = renderer);
        fill();
    } catch {
        clearMarker();
    }
}

function onVisibility(entries: IntersectionObserverEntry[]) {
    for (const { target, isIntersecting } of entries) {
        if (!(target instanceof HTMLElement && watched.has(target))) {
            continue;
        }
        if (isIntersecting) {
            visible.add(target);
        } else {
            visible.delete(target);
        }
    }
    fill();
}

export function observeGlass(element: HTMLElement) {
    if (!observer) {
        // A single observer preserves registration order when a screenful arrives together.
        observer = new IntersectionObserver(onVisibility);
        reduce = window.matchMedia(REDUCE);
        reduce.addEventListener("change", fill);
    }
    watched.add(element);
    observer.observe(element);
    return () => {
        observer?.unobserve(element);
        watched.delete(element);
        visible.delete(element);
        fill();
    };
}
