import { useOnChange } from "@outlayr/shared/lifecycle";
import { useRef, useState } from "react";
import type { CSSProperties, FocusEvent } from "react";

/** PanelUI's fade, ending at a fifth so the next tab peeks; its `--fade-*` still clear at each end. */
const FADE: CSSProperties = {
    maskImage:
        "linear-gradient(to right, rgb(0 0 0 / 0.2), #000 var(--fade-start, 0px), #000 calc(100% - var(--fade-end, 0px)), rgb(0 0 0 / 0.2))",
};

/** Scrolls only the row, never the page, so `tab` clears the fade on both sides; near an end it goes all the way. */
function reveal(list: HTMLElement, tab: Element | null, instant: boolean) {
    const max = list.scrollWidth - list.clientWidth;
    if (!tab || max <= 0) {
        return;
    }
    // Matches PanelUI's 3rem fade.
    const inset = 3 * Number.parseFloat(getComputedStyle(document.documentElement).fontSize);
    const box = list.getBoundingClientRect();
    const own = tab.getBoundingClientRect();
    const start = own.left - box.left + list.scrollLeft;
    const end = start + own.width;
    let left = list.scrollLeft;
    if (start - inset <= 0) {
        left = 0;
    } else if (end + inset >= list.scrollWidth) {
        left = max;
    } else if (start - inset < left) {
        left = start - inset;
    } else if (end + inset > left + list.clientWidth) {
        left = end + inset - list.clientWidth;
    }
    // Even when nothing moves, so a quick reversal stops the earlier glide rather than finishing it.
    const still = instant || matchMedia("(prefers-reduced-motion: reduce)").matches;
    list.scrollTo({ behavior: still ? "instant" : "smooth", left });
}

function revealChosen(tabs: HTMLElement, instant: boolean) {
    const list = tabs.querySelector<HTMLElement>("[data-slot=tabs-list]");
    if (list) {
        reveal(list, list.querySelector("[role=tab][aria-selected=true]"), instant);
    }
    return list;
}

/** The web font widens the labels after the first measure, which PanelUI's resize watch on the row can't see. */
function revealOnceFontsLoad(tabs: HTMLElement) {
    const list = revealChosen(tabs, true);
    const landed = list?.scrollLeft;
    void document.fonts.ready.then(() => {
        if (list?.isConnected && list.scrollLeft === landed) {
            revealChosen(tabs, true);
            // PanelUI rereads its fade ends on scroll.
            list.dispatchEvent(new Event("scroll"));
        }
    });
}

/**
 * A compact tab row that overflows: a stronger edge fade, and the chosen or focused tab scrolled clear of it.
 * Returns `[root, list]`: put `root` on `Tabs` and spread `list` on `Tabs.List`. A manual scroll is left alone.
 */
export function useTabReveal(value: string) {
    const node = useRef<HTMLDivElement | null>(null);
    // A deep link lands on its tab without a scroll; a later choice glides to it.
    const [root] = useState(() => (tabs: HTMLDivElement | null) => {
        node.current = tabs;
        if (tabs) {
            revealOnceFontsLoad(tabs);
        }
    });
    useOnChange([value], () => {
        if (node.current) {
            revealChosen(node.current, false);
        }
        return undefined;
    });
    const list = {
        // Keyboard focus only: scrolling a tab away mid-press loses the click, and the choice reveals anyway.
        onFocus: (event: FocusEvent<HTMLElement>) => {
            if (event.target.matches(":focus-visible")) {
                reveal(event.currentTarget, event.target.closest("[role=tab]"), false);
            }
        },
        style: FADE,
    };
    return [root, list] as const;
}
