import { setSpringClock } from "../spring";

// Chrome and Edge have frozen while linking shaders on Windows 10 (upstream #182).
const WINDOWS_ENABLED = false;
// Eight floating views took 18.4 ms per scroll frame at 4x CPU. Four left room to paint.
const MAX_VIEWS = 4;
const MARKER = "outlayr:glass-compiling";
const REDUCE = "(prefers-reduced-motion: reduce), (prefers-reduced-transparency: reduce)";

type Mount = NonNullable<ReturnType<typeof import("./renderer").startGlass>>["mount"];
const watched = new WeakSet<HTMLElement>();
let observer: IntersectionObserver | undefined;
let reduce: MediaQueryList | undefined;
const visible = new Set<HTMLElement>();
const mounted = new Map<HTMLElement, NonNullable<ReturnType<Mount>>>();
let loading: Promise<void> | undefined;
let mount: Mount | undefined;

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
    for (const element of visible) {
        if (element.closest("[data-open], [data-ending-style]")) {
            order.unshift(element);
        } else {
            order.push(element);
        }
    }
    const slots = reduce?.matches ? [] : order.slice(0, MAX_VIEWS);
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

async function load() {
    try {
        if (sessionStorage.getItem(MARKER)) {
            clearMarker();
            return;
        }
        if (
            !WINDOWS_ENABLED &&
            /Windows/i.test(navigator.userAgent) &&
            localStorage.getItem("outlayr:glass-force") !== "1"
        ) {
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
    const popup = element.parentElement;
    const state = new MutationObserver(fill);
    if (popup && element.dataset.glass === "surface") {
        state.observe(popup, { attributeFilter: ["data-open", "data-ending-style"] });
    }
    watched.add(element);
    observer.observe(element);
    return () => {
        state.disconnect();
        observer?.unobserve(element);
        watched.delete(element);
        visible.delete(element);
        fill();
    };
}
