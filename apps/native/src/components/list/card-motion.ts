import { Dimensions } from "react-native";
import type { ScaledSize } from "react-native";
import { FadeIn, FadeOut, ReduceMotion, withTiming } from "react-native-reanimated";
import type { ExitAnimationsValues, LayoutAnimationsValues } from "react-native-reanimated";
import { createSynchronizable } from "react-native-worklets";

import { EASE_OUT } from "@/theme/motion";

const LEAVE_MS = 160;
const CLOSE = { duration: 220, easing: EASE_OUT, reduceMotion: ReduceMotion.System };
/** A card's first rows can still be loading this long after it shows. */
const SETTLE_MS = 500;
/** From the commit to its first frame, on a slow phone with a long list. */
const START_MS = 500;

// On the edge's own curve: any slower at the start, and the edge cuts a row off before it has faded.
export const ROW_ARRIVES = FadeIn.duration(CLOSE.duration).easing(EASE_OUT).reduceMotion(ReduceMotion.System);
export const ROW_LEAVES = FadeOut.duration(LEAVE_MS).easing(EASE_OUT).reduceMotion(ReduceMotion.System);
/** For what takes the place of a card that leaves: its words start once the card's have gone. */
export const AFTER_CARD = FadeIn.delay(80).duration(CLOSE.duration).easing(EASE_OUT).reduceMotion(ReduceMotion.System);

// Android picks its layout animations inside React's commit, so a `layout` prop set for the occasion comes too late.
// The animation is always there instead and reads, on the UI thread, whether rows just came or went.
const movesUntil = createSynchronizable(0);

/**
 * The `layout` of rows, of their card's edge and of the cards below: one motion while a row comes or goes, and none
 * when loading, rotation or a new text size lays the page out again.
 */
export function rowsClose(values: LayoutAnimationsValues) {
    "worklet";
    const target = {
        height: values.targetHeight,
        originX: values.targetOriginX,
        originY: values.targetOriginY,
        width: values.targetWidth,
    };
    // Above the limit, the clock went back since.
    const left = movesUntil.getBlocking() - Date.now();
    if (left < 0 || left > START_MS || values.currentWidth !== values.targetWidth) {
        return { animations: target, initialValues: target };
    }
    return {
        animations: {
            height: withTiming(target.height, CLOSE),
            originX: withTiming(target.originX, CLOSE),
            originY: withTiming(target.originY, CLOSE),
            width: target.width,
        },
        initialValues: {
            height: values.currentHeight,
            originX: values.currentOriginX,
            originY: values.currentOriginY,
            width: values.currentWidth,
        },
    };
}

/** Fades with its title and rows while its bottom edge rises at the pace of the cards below. Its view must clip. */
export function cardLeaves({ currentHeight }: ExitAnimationsValues) {
    "worklet";
    return {
        animations: { height: withTiming(0, CLOSE), opacity: withTiming(0, { ...CLOSE, duration: LEAVE_MS }) },
        initialValues: { height: currentHeight, opacity: 1 },
    };
}

/** By value: iOS sends the same size again as a new object, after a system prompt for one. */
function sameWindow(a: ScaledSize, b: ScaledSize) {
    return a.width === b.width && a.height === b.height && a.scale === b.scale && a.fontScale === b.fontScale;
}

/** Tells a card's rows coming and going from the card itself coming, going or being laid out again. */
export function createCardWatch() {
    let settlesAt = Number.POSITIVE_INFINITY;
    let laidOutIn = Dimensions.get("window");
    const moveCards = () => {
        // A new text size or a rotation swaps the parts of a row before the card hears of it.
        if (Date.now() > settlesAt && sameWindow(laidOutIn, Dimensions.get("window"))) {
            movesUntil.setBlocking(Date.now() + START_MS);
        }
    };
    return {
        hide: (leaves: boolean) => {
            if (leaves) {
                moveCards();
            }
            // React cleans up a card before its rows, which no longer count as rows leaving it.
            settlesAt = Number.POSITIVE_INFINITY;
        },
        rowMounted: () => {
            moveCards();
            return moveCards;
        },
        show: () => {
            settlesAt = Date.now() + SETTLE_MS;
            laidOutIn = Dimensions.get("window");
        },
    };
}
