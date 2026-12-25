// A tab left open across a deploy asks for chunks the deploy removed, and a browser caches a failed
// dynamic import for the life of the document, so only a reload into the new build recovers.
const RELOADED_KEY = "outlayr:chunk-reload";

interface Preloader {
    preloadRoute: (options: never) => Promise<readonly object[] | undefined>;
    readonly state: { isLoading: boolean };
}

interface Page {
    build: () => string | undefined;
    events: EventTarget;
    online: () => boolean;
    reload: () => void;
    // Narrower than Storage so a test can stand in a Map, whose misses are undefined rather than null.
    storage: () => {
        getItem: (key: string) => string | null | undefined;
        setItem: (key: string, value: string) => void;
    };
}

// The entry's URL is content-hashed over every chunk name below it, so it changes with any deploy that drops one.
const browserPage = (): Page => ({
    build: () => document.querySelector<HTMLScriptElement>('script[type="module"][src]')?.src,
    events: window,
    online: () => navigator.onLine,
    reload: () => window.location.reload(),
    storage: () => window.sessionStorage,
});

function reloadOncePerBuild(page: Page) {
    const build = page.build();
    // Offline, the failure says nothing about the build, and a reload would trade the page for an error screen.
    if (build === undefined || !page.online()) {
        return;
    }
    try {
        const storage = page.storage();
        if (storage.getItem(RELOADED_KEY) === build) {
            return;
        }
        storage.setItem(RELOADED_KEY, build);
    } catch {
        // Without storage nothing would stop a reload loop.
        return;
    }
    page.reload();
}

// Vite hands the event the error the import rejects with, so a warm-up claims its own failure. A module that
// throws while evaluating, or a shared CSS preload, rejects every caller with one error, so a claim covers
// one event and the next load that fails with it still reloads.
const warmFailures = new WeakSet<Error>();

/** Starts a chunk the visitor will probably need without letting its failure reload the page. */
export function warmChunk<T>(load: () => Promise<T>) {
    load().catch((error) => {
        if (error instanceof Error) {
            warmFailures.add(error);
        }
    });
}

const INTENTS = ["pointermove", "pointerdown", "keydown"] as const;

/** Warms a chunk at the first sign of use, so a page someone only reads never downloads it. */
export function warmOnIntent<T>(load: () => Promise<T>) {
    const waiting = new AbortController();
    const start = () => {
        waiting.abort();
        warmChunk(load);
    };
    for (const intent of INTENTS) {
        window.addEventListener(intent, start, { capture: true, passive: true, signal: waiting.signal });
    }
    return () => waiting.abort();
}

export function guardChunkLoads(router: Preloader, page: Page = browserPage()) {
    let preloading = 0;
    const { preloadRoute } = router;
    router.preloadRoute = async (options) => {
        preloading += 1;
        try {
            return await preloadRoute(options);
        } finally {
            preloading -= 1;
        }
    };
    page.events.addEventListener("vite:preloadError", (event) => {
        const payload = "payload" in event ? event.payload : undefined;
        if (preloading > 0 && !router.state.isLoading) {
            // A failed intent preload only logs; the navigation that follows asks for the chunk again and decides.
            return;
        }
        // Vite rejects the import right after this event, so wait for warmChunk's catch to claim it.
        setTimeout(() => {
            if (payload instanceof Error && warmFailures.delete(payload)) {
                return;
            }
            reloadOncePerBuild(page);
        }, 0);
    });
}
