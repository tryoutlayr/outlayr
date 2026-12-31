import { requireNativeView, requireOptionalNativeModule } from "expo";
import { useReducer, useRef, useState, useSyncExternalStore } from "react";
import type { ViewProps } from "react-native";

import { useLayoutMirror } from "@/lib/lifecycle";

interface ScreenFadeModule {
    /** Covers the window with a picture of itself. False when nothing is up: Reduce Motion, or no window in front. */
    hold: () => Promise<boolean>;
    release: () => Promise<void>;
}

// Absent in a build older than this module: the change then lands at once.
const native = requireOptionalNativeModule<ScreenFadeModule>("ScreenFade");

/** For the app lock to draw: while it is on screen there is no picture, which would show what the lock hides. */
export const ScreenFadeLock = native ? requireNativeView<ViewProps>("ScreenFade") : null;

/** Where the 300 ms curve crosses half opacity, and the new screen outweighs the old one. */
const HALFWAY_MS = 60;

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
    waiting.push(write);
    // A capture is under way: its writes run in order once the picture is up. Theme and accent can change together.
    if (waiting.length > 1) {
        return;
    }
    latest += 1;
    const turn = latest;
    const held = await screen.hold().catch(() => false);
    setOldScreenShows(held);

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

/** Resolves once React has committed everything the theme change asked it to redraw, or has unmounted. */
function useCommitted(): () => Promise<void> {
    const [commit, requestCommit] = useReducer((count: number) => count + 1, 0);
    const waiters = useRef<(() => void)[]>([]);
    const mounted = useRef(false);

    useLayoutMirror([], () => {
        mounted.current = true;
        return () => {
            mounted.current = false;
        };
    });

    // Only a cleanup: it runs at the next commit and at unmount alike.
    useLayoutMirror([commit], () => () => {
        const done = waiters.current;
        waiters.current = [];
        for (const resolve of done) {
            resolve();
        }
    });

    return () =>
        new Promise((resolve) => {
            if (!mounted.current) {
                resolve();
                return;
            }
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
        if (!changed || native === null) {
            write(value);
            return undefined;
        }
        let current = true;
        const writeIfCurrent = () => {
            if (current) {
                write(value);
            }
        };
        void fadeScreen(native, writeIfCurrent, committed);
        // A newer value, or a remounted root that already wrote its own, must not be undone by this one.
        return () => {
            current = false;
        };
    });
}
