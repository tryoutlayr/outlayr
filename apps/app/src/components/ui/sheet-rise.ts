const SHEET = '[data-slot="drawer-content"][data-side="bottom"]';

const down = (frame: ComputedKeyframe | undefined) => Number.parseFloat(String(frame?.translate).split(" ")[1] ?? "0");

/** The motion the kit gave an element with `animate`, and how far down it starts and ends. */
const slideOf = (element: Element | null) => {
    for (const animation of element?.getAnimations() ?? []) {
        const { effect } = animation;
        if (effect instanceof KeyframeEffect && !(animation instanceof CSSTransition)) {
            const frames = effect.getKeyframes();
            if (frames[0]?.translate !== undefined) {
                return { animation, effect, end: down(frames.at(-1)), start: down(frames[0]) };
            }
        }
    }
    return null;
};

/**
 * The keyboard can come up while a sheet still rises. The kit then does two things at once: it restarts the rise from
 * above the page, and slides the layer around the sheet up from the keyboard. Together they start where the sheet was,
 * so the rise takes that start and the slide's timing, and the slide goes.
 */
const joinRise = (sheet: Element) => {
    const slide = slideOf(sheet.parentElement);
    const rise = slideOf(sheet);
    if (!slide) {
        return;
    }
    if (!rise) {
        // Safari paints a frame before the slide starts, and without this it shows the sheet already in place.
        slide.effect.updateTiming({ fill: "backwards" });
        return;
    }
    // One that closes ends below the page, and keeps going there.
    if (rise.end !== 0) {
        return;
    }
    const { duration, easing } = slide.effect.getTiming();
    rise.effect.setKeyframes({ translate: [`0 ${rise.start + slide.start}px`, "0 0"] });
    rise.effect.updateTiming({ duration: Number(duration), easing });
    slide.animation.cancel();
};

if (typeof window !== "undefined") {
    // The kit answers the same event, and nothing is painted before the frame.
    window.visualViewport?.addEventListener("resize", () =>
        requestAnimationFrame(() => {
            for (const sheet of document.querySelectorAll(SHEET)) {
                joinRise(sheet);
            }
        })
    );
}
