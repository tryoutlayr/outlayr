import { isIOS } from "./ios";

const SHEET = '[data-slot="drawer-content"][data-side="bottom"]';

/** How far down a `translate` puts an element. */
const downOf = (translate: string) => Number.parseFloat(translate.split(" ")[1] ?? "0");
const isDown = (element: Element) => downOf(getComputedStyle(element).translate);

/** The motion the kit gave an element with `animate`. */
const slideOf = (element: Element | null) => {
    for (const animation of element?.getAnimations() ?? []) {
        const { effect } = animation;
        if (effect instanceof KeyframeEffect && !(animation instanceof CSSTransition)) {
            const end = effect.getKeyframes().at(-1)?.translate;
            if (end !== undefined) {
                return { animation, effect, end: downOf(String(end)) };
            }
        }
    }
    return null;
};

/** Slides that make the whole way already. A resize that leaves the height alone finds the same one again. */
const joined = new WeakSet<Animation>();

/**
 * The keyboard can come up while a sheet still rises. The kit then does two things at once: it restarts the rise from
 * above the page, and slides the layer around the sheet up from the keyboard. Safari does not keep the two in step,
 * and the sheet overshoots, so the layer makes the whole way and the sheet stays still in it.
 */
const joinRise = (sheet: Element) => {
    const layer = sheet.parentElement;
    const slide = slideOf(layer);
    const rise = slideOf(sheet);
    if (!layer || !slide || joined.has(slide.animation)) {
        return;
    }
    const slideFrom = (down: number) => slide.effect.setKeyframes({ translate: [`0 ${down}px`, "0 0"] });
    // Safari paints a frame before the slide starts, and without this it shows the sheet already in place.
    slide.effect.updateTiming({ fill: "backwards" });
    // One that closes ends below the page, and keeps going there.
    if (!rise || rise.end !== 0) {
        return;
    }
    joined.add(slide.animation);
    slideFrom(isDown(layer) + isDown(sheet));
    rise.effect.setKeyframes({ translate: ["0 0", "0 0"] });
    // The kit takes a sheet that is grabbed or closed on its way from where its own rise would be by then.
    const takeOver = () => {
        const left = isDown(layer) - isDown(sheet);
        // The kit cancels a slide it replaces, and that one stays gone.
        if (Math.abs(left) >= 1 && slide.animation.playState !== "idle") {
            slideFrom(left);
            slide.animation.currentTime = 0;
            slide.animation.play();
        }
    };
    rise.animation.addEventListener("cancel", takeOver);
    // It also cancels a rise that came to its end.
    rise.animation.addEventListener("finish", () => rise.animation.removeEventListener("cancel", takeOver));
};

if (isIOS) {
    // The kit answers the same event, and nothing is painted before the frame.
    window.visualViewport?.addEventListener("resize", () =>
        requestAnimationFrame(() => {
            for (const sheet of document.querySelectorAll(SHEET)) {
                joinRise(sheet);
            }
        })
    );
}
