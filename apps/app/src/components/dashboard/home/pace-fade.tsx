import { useLatest, useLayoutMirror, useOnUnmount } from "@outlayr/shared/lifecycle";
import { useRef, useState } from "react";
import type { ReactNode } from "react";

import { createSpring } from "@/lib/spring";

interface Shown<Item> {
    enters: boolean;
    item: Item;
    leaving: boolean;
}

/** Keeps what the chart no longer has until it has faded out. A new width drops it, as its place is gone. */
export function usePresence<Item extends { id: string }>(items: readonly Item[], animated: boolean, width: number) {
    // The first ones are already in the server's HTML, so they never fade in.
    const [shown, setShown] = useState(() =>
        items.map((item): Shown<Item> => ({ enters: false, item, leaving: false }))
    );
    const content = JSON.stringify(items);
    const [seen, setSeen] = useState({ content, width });
    if (seen.content !== content || seen.width !== width) {
        const now = new Set(items.map(({ id }) => id));
        const before = new Map(shown.map((entry) => [entry.item.id, entry]));
        const left = animated && seen.width === width ? shown.filter(({ item }) => !now.has(item.id)) : [];
        setSeen({ content, width });
        setShown([
            ...items.map((item) => ({ enters: before.get(item.id)?.enters ?? true, item, leaving: false })),
            ...left.map((entry) => ({ ...entry, leaving: true })),
        ]);
    }
    const drop = (id: string) => {
        setShown((entries) => entries.filter(({ item, leaving }) => !leaving || item.id !== id));
    };
    return { drop, shown };
}

/** Fades on the line's own spring, so what comes back halfway turns around from where it is. */
export function Fade({
    animated,
    children,
    enters,
    leaving,
    onGone,
    ...group
}: {
    animated: boolean;
    children: ReactNode;
    "data-callout"?: string;
    enters: boolean;
    leaving: boolean;
    onGone: () => void;
}) {
    const node = useRef<SVGGElement>(null);
    const [from] = useState(enters && animated ? 0 : 1);
    const draw = useLatest((opacity: number) => {
        node.current?.style.setProperty("opacity", String(opacity));
        if (leaving && opacity === 0) {
            onGone();
        }
    });
    const [spring] = useState(() => createSpring({ opacity: from }, "glide", ({ opacity }) => draw.current(opacity)));
    useLayoutMirror([animated, leaving], () => {
        const next = { opacity: leaving ? 0 : 1 };
        if (animated) {
            spring.to(next);
        } else {
            spring.jump(next);
        }
    });
    useOnUnmount(spring.stop);
    return (
        <g {...group} ref={node} style={{ opacity: from }}>
            {children}
        </g>
    );
}
