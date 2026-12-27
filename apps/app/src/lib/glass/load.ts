import { setSpringClock } from "../spring";

// Chrome and Edge have frozen while linking shaders on Windows 10 (upstream #182).
const WINDOWS_ENABLED = false;
// Eight floating views took 18.4 ms per scroll frame at 4x CPU. Four left room to paint.
const MAX_VIEWS = 4;
const MARKER = "outlayr:glass-compiling";
const REDUCE = "(prefers-reduced-motion: reduce), (prefers-reduced-transparency: reduce)";

type Mount = NonNullable<ReturnType<typeof import("./renderer").startGlass>>["mount"];
const visible = new Set<HTMLElement>();
const mounted = new Map<HTMLElement, NonNullable<ReturnType<Mount>>>();
let loading: Promise<void> | undefined;
let mount: Mount | undefined;

export function repaintGlass(element: HTMLElement) {
    mounted.get(element)?.repaint();
}

function clearMarker() {
    try {
        localStorage.removeItem(MARKER);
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
    if (!mount) {
        return;
    }
    for (const element of visible) {
        if (mounted.size >= MAX_VIEWS) {
            break;
        }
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
        if (localStorage.getItem(MARKER)) {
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
        if (!visible.size) {
            loading = undefined;
            return;
        }
        const { startGlass } = await import("./renderer");
        if (!visible.size) {
            loading = undefined;
            return;
        }
        localStorage.setItem(MARKER, "1");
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

export function observeGlass(element: HTMLElement) {
    const media = window.matchMedia(REDUCE);
    let inView = false;
    let disposed = false;
    function release() {
        visible.delete(element);
        mounted.get(element)?.remove();
        if (mounted.delete(element)) {
            fill();
        }
    }
    function sync() {
        if (disposed || !inView || media.matches) {
            release();
            return;
        }
        visible.add(element);
        loading ??= load();
        fill();
    }
    const observer = new IntersectionObserver(([entry]) => {
        inView = entry?.isIntersecting ?? false;
        sync();
    });
    observer.observe(element);
    media.addEventListener("change", sync);
    return () => {
        disposed = true;
        observer.disconnect();
        media.removeEventListener("change", sync);
        release();
    };
}
