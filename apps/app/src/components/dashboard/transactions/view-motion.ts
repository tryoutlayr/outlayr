import { arrive, copyShown, depart, still } from "@/components/ui/flow-motion";
import { forget } from "@/lib/dissolve";

interface View {
    copy: HTMLElement;
    region: HTMLElement;
    scroll: number;
    week: boolean;
}

let last: View | undefined;

const weekIn = (list: HTMLElement) => list.querySelector<HTMLElement>("[data-week]");

/**
 * Another tab or saved view mounts another list. The one before it dissolves where it stood while the new one fades in,
 * and the week chart stays as it is when both show it.
 */
export function viewMotion(region: HTMLElement | null) {
    const list = region?.parentElement;
    if (!region || !list) {
        return undefined;
    }
    const before = last?.region === region ? undefined : last;
    last = undefined;
    if (before) {
        const week = weekIn(list);
        const old = weekIn(before.copy);
        const both = before.week && Boolean(week?.offsetHeight);
        if (old && before.week) {
            Object.assign(old.style, { display: "block", visibility: both ? "hidden" : "" });
        }
        list.after(before.copy);
        before.copy.scrollTop = before.scroll;
        depart(before.copy, [before.region]);
        if (week && !week.offsetHeight) {
            // A fade left running out of sight would be half over when the chart comes back.
            forget(week);
        } else if (week && !before.week) {
            arrive(week);
        }
        arrive(region);
    }
    // Read after each layout and not on the way out: by then React may have put the next tab's figures above the list.
    let place: Partial<CSSStyleDeclaration> = {};
    const sizes = new ResizeObserver(() => {
        const { offsetHeight, offsetLeft, offsetTop, offsetWidth } = list;
        place = {
            height: `${offsetHeight}px`,
            left: `${offsetLeft}px`,
            top: `${offsetTop}px`,
            width: `${offsetWidth}px`,
        };
    });
    sizes.observe(list);
    return () => {
        sizes.disconnect();
        const copy = copyShown(list);
        if (!(copy instanceof HTMLElement)) {
            return;
        }
        still(copy);
        copy.dataset.flowOut = "";
        Object.assign(copy.style, place);
        const view = { copy, region, scroll: list.scrollTop, week: Boolean(weekIn(list)?.offsetHeight) };
        last = view;
        // The next list mounts in the same commit.
        setTimeout(() => {
            if (last === view) {
                last = undefined;
            }
        }, 0);
    };
}
