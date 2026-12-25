import { Skia } from "@shopify/react-native-skia";
import type { SkImage } from "@shopify/react-native-skia";
import { useRef, useState } from "react";
import type { ComponentRef, RefObject } from "react";
import { findNodeHandle } from "react-native";
import type { View } from "react-native";
import { cancelAnimation, Easing, useReducedMotion, useSharedValue, withTiming } from "react-native-reanimated";
import type { SharedValue } from "react-native-reanimated";

import { useTimers } from "@/lib/lifecycle";

const TURN_MS = 860;
const TURN_EASE = Easing.inOut(Easing.quad);
/** The sheet has cleared the figures above the pad by now, so they can change in plain sight. */
const CLEAR_MS = TURN_MS * 0.8;

export interface PageTurn {
    /** The page lying on top of the pad. */
    page: number;
    sheet: SkImage | null;
    turn: SharedValue<number>;
    turnTo: (next: number) => void;
}

interface PageTurnOptions {
    /** The sheet is off the figures above the pad. Keep this light: the sheet is still falling. */
    onClear: (page: number) => void;
    /** The sheet has landed, so heavier work can no longer drop a frame of the turn. */
    onRest: (page: number) => void;
    pageRef: (page: number) => RefObject<ComponentRef<typeof View> | null>;
}

/** Turns between pages that are all mounted; `pageRef` hands back the mounted one. */
export function usePageTurn({ onClear, onRest, pageRef }: PageTurnOptions): PageTurn {
    const reduced = useReducedMotion();
    const timers = useTimers();
    const turn = useSharedValue(0);
    const [page, setPage] = useState(0);
    const [sheet, setSheet] = useState<SkImage | null>(null);
    const at = useRef(0);
    const run = useRef(0);
    const turning = useRef(false);
    /** `onClear` has run and `onRest` is still owed. */
    const cleared = useRef(false);

    // Two frames: one for React to commit, one for Skia to draw what it committed.
    const drawn = () =>
        new Promise<void>((resolve) => {
            timers.frame(() => timers.frame(() => resolve()));
        });

    const rest = (next: number) => {
        turning.current = false;
        setPage(next);
        onClear(next);
        onRest(next);
    };

    const play = async (from: number, to: number, mine: number) => {
        const forward = to > from;
        const tag = findNodeHandle(pageRef(forward ? from : to).current);
        const image = tag === null || tag === undefined ? null : await Skia.Image.MakeImageFromViewTag(tag);
        if (run.current !== mine) {
            return;
        }
        if (image === null) {
            rest(to);
            return;
        }
        turn.set(forward ? 0 : 1);
        setSheet(image);
        await drawn();
        if (run.current !== mine) {
            return;
        }
        if (forward) {
            setPage(to);
        }
        turn.set(withTiming(forward ? 1 : 0, { duration: TURN_MS, easing: TURN_EASE }));
        timers.after(CLEAR_MS, () => {
            cleared.current = true;
            onClear(to);
        });
        timers.after(TURN_MS + 32, () => {
            setPage(to);
            void drawn().then(() => {
                if (run.current === mine) {
                    turning.current = false;
                    cleared.current = false;
                    setSheet(null);
                    onRest(to);
                }
            });
        });
    };

    const turnTo = (target: number) => {
        const from = at.current;
        if (target === from) {
            return;
        }
        at.current = target;
        run.current += 1;
        const mine = run.current;
        if (reduced) {
            rest(target);
            return;
        }
        const interrupted = turning.current;
        timers.clear();
        cancelAnimation(turn);
        if (cleared.current) {
            cleared.current = false;
            onRest(from);
        }
        turning.current = true;
        const start = async () => {
            if (interrupted) {
                setPage(from);
                setSheet(null);
                await drawn();
            }
            if (run.current === mine) {
                await play(from, target, mine);
            }
        };
        start().catch(() => {
            if (run.current === mine) {
                setSheet(null);
                rest(target);
            }
        });
    };

    return { page, sheet, turn, turnTo };
}
