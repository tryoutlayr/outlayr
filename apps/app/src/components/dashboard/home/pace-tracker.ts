import { useLatest, useLayoutMirror, useOnUnmount } from "@outlayr/shared/lifecycle";
import { useState } from "react";

import { createSpring } from "@/lib/spring";

interface Spot {
    x: number;
    /** Left out by a chart that takes the height from its own curve. */
    y?: number;
}

type Frame = Readonly<Record<"reveal" | "x" | "y", number>>;

function tracker(write: (frame: Frame) => void) {
    let target: Frame = { reveal: 0, x: 0, y: 0 };
    let current = target;
    const spring = createSpring(target, "track", (frame) => {
        current = frame;
        write(frame);
    });
    const go = (next: Frame, animated: boolean) => {
        target = next;
        if (animated) {
            spring.to(next);
        } else {
            spring.jump(next);
        }
    };
    return {
        /** Appears where it is asked for, not on the way there from the last spot. */
        show({ x, y = 0 }: Spot, animated: boolean) {
            if (!current.reveal) {
                spring.jump({ reveal: 0, x, y });
            }
            go({ reveal: 1, x, y }, animated);
        },
        hide(animated: boolean) {
            if (target.reveal) {
                go({ ...current, reveal: 0 }, animated);
            }
        },
        shown: () => target.reveal > 0,
        redraw: () => write(current),
        finish: () => spring.jump(target),
        stop: spring.stop,
    };
}

export function useTracker(animated: boolean, write: (frame: Frame) => void) {
    const draw = useLatest(write);
    const [motion] = useState(() => tracker((frame) => draw.current(frame)));
    useLayoutMirror([animated], () => {
        if (!animated) {
            motion.finish();
        }
    });
    useOnUnmount(motion.stop);
    return motion;
}
