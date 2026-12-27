import { drawDom } from "#liquid-glass/dom-snapshot";
import { DESIGN_HEIGHT, getGlassEngine, rgbCss } from "#liquid-glass/engine";
import type { GlassEngine, GlassLens, GlassView, Rgb } from "#liquid-glass/engine";

import { createSpring } from "../spring";

/** How far a travelling selection swells on each side, in pixels. */
const SWELL = 5;
/** Below this speed, in pixels a second, a selection has arrived and settles back onto the track. */
const LANDED = 120;

function rgb(engine: GlassEngine, css: string): Rgb {
    const [red, green, blue] = engine.resolveColor(css);
    return [red, green, blue];
}

function skipped(node: Element) {
    return node.matches("[data-glass-skip]");
}

function outset(box: DOMRect, track: Element, swell: number, scale: number) {
    let room = swell * scale;
    // A track that clips would cut the pill flat, and one that scrolls would gain a scrollbar.
    if (getComputedStyle(track).overflow !== "visible") {
        const edge = track.getBoundingClientRect();
        const left = edge.left + track.clientLeft * scale;
        const top = edge.top + track.clientTop * scale;
        const right = left + track.clientWidth * scale;
        const bottom = top + track.clientHeight * scale;
        room = Math.max(0, Math.min(room, box.left - left, right - box.right, box.top - top, bottom - box.bottom));
    }
    return new DOMRect(box.x - room, box.y - room, box.width + room * 2, box.height + room * 2);
}

/** The colour the glass lies on: the nearest opaque background, or the glass bar that stands in for one. */
function backing(engine: GlassEngine, from: Element | null, fallback: string) {
    for (let node = from; node; node = node.parentElement) {
        const bar = node.querySelector(":scope > [data-glass=surface]");
        const { backgroundColor } = getComputedStyle(bar ?? node);
        if (engine.resolveColor(backgroundColor)[3] === 1) {
            return rgb(engine, backgroundColor);
        }
    }
    return rgb(engine, fallback);
}

function lensFor(element: HTMLElement, engine: GlassEngine, lift: number, repaint: () => void): GlassLens | null {
    const host = element.parentElement;
    const rest = element.getBoundingClientRect();
    // The screen box includes popup scale. The engine writes layout pixels back to the canvas.
    const style = getComputedStyle(element);
    const layout = Number.parseFloat(style.width);
    if (!host || !layout || !rest.width || !rest.height) {
        return null;
    }
    const zoom = element.dataset.glass === "zoom";
    const floating = element.dataset.glass === "surface";
    const selection = element.dataset.glass === "selection";
    const dark = document.documentElement.dataset.theme === "dark";
    const scale = rest.width / layout;
    const track = (host.dataset.slot === "tabs-indicator" ? host.parentElement : host) ?? host;
    const box = lift ? outset(rest, track, SWELL * lift, scale) : rest;
    const swell = (rest.left - box.left) / scale;
    const width = box.width / scale;
    const height = box.height / scale;
    const color = rgb(engine, style.color);
    // A zoom lens lies on its plot. The others start from behind the track, which a swollen pill reaches past.
    const under = zoom ? track : track.parentElement;
    const surface = backing(engine, under, style.getPropertyValue("--color-app-page"));
    const half = Math.min(width, height) / 2;
    const radius = Math.min(half, Number.parseFloat(style.borderTopLeftRadius) + swell);
    const depth = Math.min(32, half * (zoom ? 0.34 : 0.32));
    const unit = Math.min(height, 120) / DESIGN_HEIGHT;
    // A selection turns from a flat pill into glass as it lifts. Everything else is glass throughout.
    const optics = selection ? lift : 1;
    const shine = dark ? 0.24 : 0.68;
    return {
        left: -swell,
        top: -swell,
        width,
        height,
        unit,
        scale,
        radius,
        cx: width / 2,
        cy: height / 2,
        hx: width / 2,
        hy: height / 2,
        bodyX: 0,
        bevel: Math.min(52, (radius / unit) * 1.2),
        screenX: box.left + box.width / 2,
        screenY: box.top + box.height / 2,
        shadow: 0,
        shadowOffset: 0,
        shadowSoftness: 1,
        strength: (dark ? 0.52 : 0.65) * optics,
        color,
        surface,
        edgeClear: 0.18,
        cursorLight: false,
        pointerLight: false,
        // The engine's own shading takes red and green out of white and leaves the blue, which greys a light page.
        // glass.css shades the light bevel from our tokens instead.
        tune: dark
            ? { rim: 0.2 * optics, saturation: zoom ? 1.35 : 1.08 }
            : { rim: 0.65 * optics, saturation: 1, reflection: 0, inner: 0 },
        refraction: {
            front: false,
            refract: 44 * optics,
            magnify: 0,
            dispersion: (zoom ? 0.35 : 0.2) * optics,
            blurCenter: floating ? 0.35 : 0,
            blurEdge: 2.2 * optics,
            frost: floating ? 0.9 : 0.05,
            blur: floating ? 8 : 0,
            bezel: {
                depth,
                bend: depth * 0.73 * optics,
                zoom: zoom ? 1.65 : 1 + 0.13 * lift,
                split: 0.06 + 0.08 * lift,
                shine: shine * optics,
            },
            paint(back) {
                const options = {
                    origin: box,
                    region: box,
                    cacheKey: `${document.documentElement.dataset.theme}:${element.dataset.glassRevision ?? ""}`,
                    onStale: repaint,
                };
                back.fillStyle = rgbCss(surface);
                back.fillRect(0, 0, width, height);
                back.save();
                back.scale(1 / scale, 1 / scale);
                if (!selection) {
                    drawDom(back, floating ? document.body : track, {
                        ...options,
                        skip: (node) => (floating && node === host) || skipped(node),
                    });
                    back.restore();
                    return;
                }
                const bar = track.querySelector(":scope > [data-glass=surface]");
                drawDom(back, track, { ...options, skip: (node) => node !== track && node !== bar });
                // The tint goes under the labels, so they stay crisp while it clears and comes back.
                back.globalAlpha = 1 - lift;
                back.fillStyle = rgbCss(color);
                back.fillRect(0, 0, box.width, box.height);
                back.globalAlpha = 1;
                // A landed selection leaves the ink to the original DOM.
                if (lift) {
                    for (const label of track.children) {
                        drawDom(back, label, { ...options, skip: skipped });
                    }
                }
                back.restore();
            },
        },
    };
}

// The snapshot draws glyphs at their CSS size, so labels in a popup that is zooming in or out would not match.
function scaled(element: HTMLElement) {
    const { width, height } = element.getBoundingClientRect();
    return Math.abs(width - element.offsetWidth) > 1 || Math.abs(height - element.offsetHeight) > 1;
}

export function startGlass(compiled: () => void) {
    const engine = getGlassEngine();
    if (!engine) {
        return;
    }
    let lost = false;
    let first = true;
    function finishCompile() {
        if (first) {
            first = false;
            compiled();
        }
    }
    function mount(element: HTMLElement) {
        const host = element.parentElement;
        const canvas = element.querySelector("canvas");
        const ctx = canvas?.getContext("2d");
        if (lost || !engine || !canvas || !ctx || !host) {
            return;
        }
        let lift = 0;
        let raised = false;
        let pill: GlassLens | null = null;
        function repaint() {
            view.dirty = true;
            engine?.wake();
        }
        // Speed alone would snap the tint and the swell. The lift eases in on departure and out on arrival.
        const raise = createSpring({ lift }, "settle", (frame) => {
            ({ lift } = frame);
            repaint();
        });
        // The bevel in glass.css follows the swell, which the element's own box does not.
        function present(lifted: boolean) {
            element.toggleAttribute("data-glass-lifted", lifted);
            const bevel = {
                "--glass-lift": `${lift}`,
                "--glass-swell": `${-(pill?.left ?? 0)}px`,
                "--glass-radius": `${pill?.radius ?? 0}px`,
            };
            for (const [name, value] of Object.entries(bevel)) {
                element.style.setProperty(name, lifted ? value : null);
            }
        }
        const view: GlassView = {
            canvas,
            ctx,
            visible: true,
            dirty: true,
            parts: ["bend", "lit"],
            step: () => false,
            lens: () => {
                pill = lensFor(element, engine, lift, repaint);
                return pill;
            },
            drawn() {
                finishCompile();
                present(lift > 0 && !scaled(element));
                if (element.dataset.glassReady === undefined) {
                    element.dataset.glassReady = "";
                }
            },
            lost() {
                lost = true;
                finishCompile();
                rest();
            },
        };
        const resize = new ResizeObserver(repaint);
        resize.observe(element);
        const changes = new MutationObserver(repaint);
        changes.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
        changes.observe(host, { attributes: true, attributeFilter: ["data-open", "data-ending-style"] });
        host.addEventListener("transitionend", repaint);
        if (element.dataset.glass === "surface") {
            window.addEventListener("scroll", repaint, { capture: true, passive: true });
        }
        function rest() {
            raise.stop();
            resize.disconnect();
            changes.disconnect();
            host?.removeEventListener("transitionend", repaint);
            window.removeEventListener("scroll", repaint, true);
            // The engine's last box would outlive a resize of the CSS surface.
            canvas?.removeAttribute("style");
            delete element.dataset.glassReady;
            present(false);
        }
        engine.add(view);
        return {
            move(speed: number) {
                if (lost) {
                    return;
                }
                if (element.dataset.glass === "selection") {
                    const travelling = speed > LANDED && (raised || !scaled(element));
                    if (raised !== travelling) {
                        raised = travelling;
                        raise.to({ lift: raised ? 1 : 0 });
                    }
                }
                repaint();
            },
            remove() {
                engine.remove(view);
                rest();
            },
        };
    }
    return { drive: engine.drive, mount };
}
