import { requireOptionalNativeModule } from "expo";
import { useReducer, useRef, useState, useSyncExternalStore } from "react";

import { useLayoutMirror } from "@/lib/lifecycle";

interface ScreenFadeModule {
    /** Covers the window with a picture of itself. False when nothing is up: Reduce Motion, or no window in front. */
    hold: () => Promise<boolean>;
    release: () => Promise<void>;
}

// Absent in a build older than this module: the change then lands at once.
const native = requireOptionalNativeModule<ScreenFadeModule>("ScreenFade");

/** Where the curve passes the middle of the 300 ms, and the new screen outweighs the old one. */
const HALFWAY_MS = 80;

let waiting: (() => void)[] = [];
let latest = 0;
let oldScreenShows = false;
const listeners = new Set<() => void>();

function setOldScreenShows(next: boolean): void {
    oldScreenShows = next;
    for (const listener of listeners) {
        listener();
    }
}

function subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
}

const nextFrame = () =>
    new Promise<void>((resolve) => {
        requestAnimationFrame(() => {
            resolve();
        });
    });

/** Runs `write` under a picture of the old screen, then fades the picture out. A later call takes over the fade. */
async function fadeScreen(screen: ScreenFadeModule, write: () => void, committed: () => Promise<void>): Promise<void> {
    latest += 1;
    const turn = latest;
    waiting.push(write);
    const held = await screen.hold().catch(() => false);
    setOldScreenShows(held);

    // Every waiting write, in order: theme and accent can change together, and neither may be dropped.
    const writes = waiting;
    waiting = [];
    for (const run of writes) {
        run();
    }
    if (!held) {
        return;
    }
    // The native appearance answers within a frame, which is where "system" learns its theme.
    await nextFrame();
    await committed();
    await nextFrame();
    if (turn !== latest) {
        return;
    }
    await screen.release();
    setTimeout(() => {
        if (turn === latest) {
            setOldScreenShows(false);
        }
    }, HALFWAY_MS);
}

/** `value`, held back until the fade is halfway: for the system bars, which draw over the picture. */
export function useAfterFadeTurns<Value>(value: Value): Value {
    const held = useSyncExternalStore(subscribe, () => oldScreenShows);
    const [shown, setShown] = useState(value);
    if (!held && !Object.is(shown, value)) {
        setShown(value);
    }
    return held ? shown : value;
}

/** Resolves once React has committed everything the theme change asked it to redraw. */
function useCommitted(): () => Promise<void> {
    const [commit, requestCommit] = useReducer((count: number) => count + 1, 0);
    const waiters = useRef<(() => void)[]>([]);

    useLayoutMirror([commit], () => {
        const done = waiters.current;
        waiters.current = [];
        for (const resolve of done) {
            resolve();
        }
    });

    return () =>
        new Promise((resolve) => {
            waiters.current.push(resolve);
            // Same priority as uniwind's own updates, so React commits it with them or after them.
            requestCommit();
        });
}

/** Writes at once on mount, before the first paint, and through the fade when `value` changes after that. */
export function useFadedWrite<Value>(value: Value, write: (value: Value) => void): void {
    const written = useRef<{ value: Value } | null>(null);
    const committed = useCommitted();

    useLayoutMirror([value], () => {
        const changed = written.current !== null && !Object.is(written.current.value, value);
        written.current = { value };
        if (changed && native !== null) {
            void fadeScreen(native, () => write(value), committed);
        } else {
            write(value);
        }
    });
}
