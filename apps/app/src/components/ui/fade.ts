const running = new Map<Element, { animation: Animation; frame: unknown }>();

/** Fades in something new. Unlike a CSS entrance it does not play again when React moves the node. */
export function fadeIn(node: HTMLElement, delay = 0) {
    const style = getComputedStyle(node);
    const duration = Number.parseFloat(style.getPropertyValue("--duration-app-dissolve"));
    if (!(duration > 0)) {
        return;
    }
    const animation = node.animate(
        { opacity: [0, 1] },
        {
            delay,
            duration,
            easing: style.getPropertyValue("--ease-app-dissolve").trim() || "ease-out",
            fill: "backwards",
        }
    );
    const fade = { animation, frame: document.timeline.currentTime };
    const done = () => (running.get(node) === fade ? running.delete(node) : undefined);
    animation.addEventListener("finish", done);
    animation.addEventListener("cancel", done);
    running.set(node, fade);
}

/** Whether something is still fading in from an earlier frame. What replaces it must not wait, or nothing shows. */
export const stillFading = () => [...running.values()].some(({ frame }) => frame !== document.timeline.currentTime);

/** How much of it was on screen, also once React has removed it. What leaves halfway in would flash from 1. */
export const shownOf = (node: Element) => running.get(node)?.animation.effect?.getComputedTiming().progress ?? 1;

/** A copy that shows as much of everything as the original does right now. */
export function copyShown(node: HTMLElement) {
    const faint = new Map<HTMLElement, number>();
    // A CSS entrance is only known while the node is still in the page.
    for (const { effect } of node.isConnected ? node.getAnimations({ subtree: true }) : []) {
        if (effect instanceof KeyframeEffect && effect.target instanceof HTMLElement && !effect.pseudoElement) {
            faint.set(effect.target, Number(getComputedStyle(effect.target).opacity));
        }
    }
    for (const each of running.keys()) {
        if (each instanceof HTMLElement && node.contains(each)) {
            faint.set(each, shownOf(each));
        }
    }
    const kept = [...faint].map(([each]) => [each, each.style.opacity] as const);
    for (const [each, opacity] of faint) {
        each.style.opacity = String(opacity);
    }
    const copy = node.cloneNode(true);
    for (const [each, opacity] of kept) {
        each.style.opacity = opacity;
    }
    return copy;
}
