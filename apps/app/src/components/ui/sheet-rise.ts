import { isIOS } from "./ios";

const SHEET = '[data-slot="drawer-content"][data-side="bottom"]';
const FRAME = 1000 / 60;

const down = (frame: ComputedKeyframe | undefined) => Number.parseFloat(String(frame?.translate).split(" ")[1] ?? "0");

/** The motion the kit gave an element with `animate`: from how far down, to how far down, and where it is by when. */
const slideOf = (element: Element | null) => {
    for (const animation of element?.getAnimations() ?? []) {
        const { effect } = animation;
        if (effect instanceof KeyframeEffect && !(animation instanceof CSSTransition)) {
            const frames = effect.getKeyframes();
            if (frames.length === 2 && frames[0]?.translate !== undefined) {
                const from = down(frames[0]);
                const to = down(frames[1]);
                const probe = new Animation(new KeyframeEffect(null, null, effect.getTiming()), null);
                const at = (time: number) => {
                    probe.currentTime = time;
                    return from + (to - from) * (probe.effect?.getComputedTiming().progress ?? 1);
                };
                return { animation, at, duration: Number(effect.getTiming().duration), effect, to };
            }
        }
    }
    return null;
};

/**
 * The keyboard can come up while a sheet still rises. The kit then does two things at once: it restarts the rise from
 * above the page, and slides the layer around the sheet up from the keyboard. The kit takes a sheet that is grabbed or
 * closed on its way from where it knows the rise to be, so that stays, and the slide makes one motion of the two.
 */
const joinRise = (sheet: Element) => {
    const slide = slideOf(sheet.parentElement);
    const rise = slideOf(sheet);
    if (!slide) {
        return;
    }
    // Safari paints a frame before the slide starts, and without this it shows the sheet already in place.
    slide.effect.updateTiming({ fill: "backwards" });
    // One that closes ends below the page, and keeps going there.
    if (!rise || rise.to !== 0 || rise.animation.startTime === null) {
        return;
    }
    const now = Number(rise.animation.currentTime);
    const start = rise.at(now) + slide.at(0);
    const duration = Math.max(slide.duration, rise.duration - now);
    const steps = Math.ceil(duration / FRAME);
    const translate = Array.from({ length: steps + 1 }, (_, step) => {
        const time = (step / steps) * duration;
        const left = slide.at(time) / slide.at(0);
        return `0 ${start * left - rise.at(now + time)}px`;
    });
    slide.effect.setKeyframes({ translate });
    slide.effect.updateTiming({ duration, easing: "linear" });
    slide.animation.startTime = Number(rise.animation.startTime) + now;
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
