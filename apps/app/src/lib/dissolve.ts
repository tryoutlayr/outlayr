interface Fade {
    animation: Animation | undefined;
    /** CSS plays this one, and `animation` only keeps its time. */
    followed?: true;
    from: number;
    to: 0 | 1;
}

/** How long new content waits, in ms, for whole content to be nearly gone. Two amounts must never both be readable. */
export const NEARLY_GONE = 56;

const FADING = "[data-fading]";
const fades = new WeakMap<Element, Fade>();
let tokens: { ease: string; in: number; out: number } | undefined;

function readTokens() {
    const style = getComputedStyle(document.documentElement);
    return {
        ease: style.getPropertyValue("--ease-app-dissolve").trim() || "ease-out",
        in: Number.parseFloat(style.getPropertyValue("--duration-app-dissolve")),
        out: Number.parseFloat(style.getPropertyValue("--duration-app-press")),
    };
}

/** The opacity a fade has reached. It stays readable after React removes the element, when its style is gone. */
export function opacityOf(node: Element) {
    const fade = fades.get(node);
    if (!fade) {
        return 1;
    }
    const progress = fade.animation?.effect?.getComputedTiming().progress ?? 1;
    return fade.from + (fade.to - fade.from) * progress;
}

/** Fades from what is on screen now, so an interrupted fade never flashes. `from` counts for a node's first fade. */
export function dissolve(
    node: HTMLElement,
    { delay = 0, from = 1, onEnd, to }: { delay?: number; from?: number; onEnd?: () => void; to: 0 | 1 }
) {
    const last = fades.get(node);
    if (last?.to === to) {
        return;
    }
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (!still) {
        tokens ??= readTokens();
    }
    const start = last ? opacityOf(node) : from;
    const length = to ? (tokens?.in ?? 0) : (tokens?.out ?? 0);
    const animation = node.animate([{ opacity: start }, { opacity: to }], {
        delay: still || start === to ? 0 : delay,
        duration: still || start === to ? 0 : length,
        easing: tokens?.ease,
        fill: "both",
    });
    const fade: Fade = { animation, from: start, to };
    last?.animation?.cancel();
    fades.set(node, fade);
    node.dataset.fading = "";
    animation.addEventListener("finish", () => {
        if (to) {
            fade.animation = undefined;
            animation.cancel();
            delete node.dataset.fading;
        }
        onEnd?.();
    });
}

const entrancesOf = (node: Element, options?: GetAnimationsOptions) =>
    node
        .getAnimations(options)
        .filter((each) => each instanceof CSSAnimation && Number.isFinite(each.effect?.getComputedTiming().endTime));

/** Skips the entrance CSS would play, here and inside, and carries on from the opacity on screen. */
export function skipEntrance(node: HTMLElement) {
    const at = opacityOf(node);
    for (const entrance of entrancesOf(node, { subtree: true })) {
        entrance.finish();
    }
    if (at < 1 && fades.get(node)?.followed) {
        forget(node);
        dissolve(node, { from: at, to: 1 });
    }
}

/** Keeps pace with the entrances CSS plays on `selector`: once a node is removed, the browser forgets its own. */
export function followEntrances(root: HTMLElement, selector: string) {
    for (const entrance of entrancesOf(root, { subtree: true })) {
        const { effect } = entrance;
        const node = effect instanceof KeyframeEffect && !effect.pseudoElement ? effect.target : null;
        if (!effect || !node?.matches(selector) || fades.has(node)) {
            continue;
        }
        tokens ??= readTokens();
        const { delay, duration } = effect.getTiming();
        const pace = new Animation(
            new KeyframeEffect(node, null, { delay, duration, easing: tokens.ease, fill: "both" })
        );
        const fade: Fade = { animation: pace, followed: true, from: 0, to: 1 };
        fades.set(node, fade);
        pace.play();
        pace.currentTime = entrance.currentTime;
        pace.addEventListener("finish", () => {
            fade.animation = undefined;
        });
    }
}

/** For a node that went out of sight without leaving the page: its next fade starts from nothing. */
export function forget(node: Element) {
    fades.get(node)?.animation?.cancel();
    fades.delete(node);
}

/** A clone carries no animation, so whatever was fading inside the original keeps the opacity it had. */
export function holdFades(original: Element, clone: Element) {
    const held = [...original.querySelectorAll(FADING)];
    for (const [index, each] of [...clone.querySelectorAll<HTMLElement>(FADING)].entries()) {
        const source = held[index];
        each.style.opacity = source ? String(opacityOf(source)) : "";
    }
}
