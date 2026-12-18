/**
 * Lifts `leaving` (itself `[data-flip]`) out of the flow where it stands against the positioned `root`, then slides the
 * `[data-flip]` elements after it into the gap with transforms (FLIP). Returns the undo for a leave called off.
 */
export function liftAndClose(root: HTMLElement, leaving: HTMLElement): () => void {
    const marked = [...root.querySelectorAll<HTMLElement>("[data-flip]")];
    const visible: { before: number; element: HTMLElement }[] = [];
    let outer: HTMLElement | null = null;
    for (const element of marked.slice(marked.indexOf(leaving) + 1)) {
        // Document order puts a nested element right after its container, which carries it along.
        if (leaving.contains(element) || outer?.contains(element)) {
            continue;
        }
        outer = element;
        const before = element.getBoundingClientRect().top;
        // Rows below the fold land below the fold either way; reading on would only cost layout work.
        if (before >= window.innerHeight) {
            break;
        }
        visible.push({ before, element });
    }
    const rootTop = root.getBoundingClientRect().top;
    const leavingTop = leaving.getBoundingClientRect().top;

    Object.assign(leaving.style, { insetInline: "0", position: "absolute", top: `${leavingTop - rootTop}px` });
    const slides: Animation[] = [];
    const undo = () => {
        for (const slide of slides) {
            slide.cancel();
        }
        Object.assign(leaving.style, { insetInline: "", position: "", top: "" });
    };

    const style = getComputedStyle(root);
    const duration = Number.parseFloat(style.getPropertyValue("--duration-app-dissolve"));
    if (!(duration > 0)) {
        return undo;
    }
    const easing = style.getPropertyValue("--ease-app-dissolve").trim() || "ease-out";
    for (const { before, element } of visible) {
        const shift = before - element.getBoundingClientRect().top;
        if (shift !== 0) {
            slides.push(element.animate([{ translate: `0 ${shift}px` }, { translate: "0 0" }], { duration, easing }));
        }
    }
    return undo;
}
