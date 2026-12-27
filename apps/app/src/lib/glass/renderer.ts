import { drawDom } from "#liquid-glass/dom-snapshot";
import { DESIGN_HEIGHT, getGlassEngine, rgbCss } from "#liquid-glass/engine";
import type { GlassEngine, GlassLens, GlassView, Rgb } from "#liquid-glass/engine";

function rgb(engine: GlassEngine, css: string): Rgb {
    const [red, green, blue] = engine.resolveColor(css);
    return [red, green, blue];
}

function lensFor(element: HTMLElement, engine: GlassEngine, repaint: () => void): GlassLens | null {
    const host = element.parentElement;
    const box = element.getBoundingClientRect();
    const { width, height } = box;
    if (!host || !width || !height) {
        return null;
    }
    const zoom = element.dataset.glass === "zoom";
    const floating = element.dataset.glass === "surface";
    const dark = document.documentElement.dataset.theme === "dark";
    const style = getComputedStyle(element);
    const color = rgb(engine, style.color);
    const surface = rgb(engine, style.getPropertyValue("--color-app-bg"));
    const blur = floating ? 8 : 3;
    const frost = floating ? 0.9 : 0.82;
    const half = Math.min(width, height) / 2;
    const radius = Math.min(half, Number.parseFloat(style.borderTopLeftRadius));
    const depth = Math.min(32, half * (zoom ? 0.34 : 0.32));
    const unit = Math.min(height, 120) / DESIGN_HEIGHT;
    return {
        left: 0,
        top: 0,
        width,
        height,
        unit,
        radius,
        cx: width / 2,
        cy: height / 2,
        hx: width / 2,
        hy: height / 2,
        bodyX: 0,
        bevel: Math.min(52, (radius / unit) * 1.2),
        screenX: box.left + width / 2,
        screenY: box.top + height / 2,
        shadow: 0,
        shadowOffset: 0,
        shadowSoftness: 1,
        strength: dark ? 0.52 : 0.65,
        color,
        surface,
        edgeClear: 0.18,
        cursorLight: false,
        pointerLight: false,
        tune: { rim: dark ? 0.35 : 0.65, saturation: zoom ? 1.35 : 1.08 },
        refraction: {
            front: false,
            refract: 44,
            magnify: 0,
            dispersion: zoom ? 0.35 : 0.2,
            blurCenter: zoom ? 0 : 0.35,
            blurEdge: 2.2,
            frost: zoom ? 0.05 : frost,
            blur: zoom ? 0 : blur,
            bezel: { depth, bend: depth * 0.73, zoom: zoom ? 1.65 : 1, split: 0.06, shine: dark ? 0.42 : 0.68 },
            paint(back) {
                back.fillStyle = rgbCss(surface);
                back.fillRect(0, 0, width, height);
                drawDom(back, floating ? document.body : host, {
                    origin: box,
                    region: box,
                    cacheKey: document.documentElement.dataset.theme,
                    onStale: repaint,
                    // Never refract our own foreground text, or another glass canvas back into itself.
                    skip: (node) =>
                        (floating && node === host) ||
                        node.matches("[data-glass-skip]") ||
                        (!zoom && !floating && node !== host),
                });
            },
        },
    };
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
        function repaint() {
            view.dirty = true;
            engine?.wake();
        }
        const view: GlassView = {
            canvas,
            ctx,
            visible: true,
            dirty: true,
            parts: ["bend", "lit"],
            step: () => false,
            lens: () => lensFor(element, engine, repaint),
            drawn() {
                finishCompile();
                if (element.dataset.glassReady === undefined) {
                    element.dataset.glassReady = "";
                }
            },
            lost() {
                lost = true;
                finishCompile();
                delete element.dataset.glassReady;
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
        engine.add(view);
        return {
            repaint,
            remove() {
                resize.disconnect();
                changes.disconnect();
                host.removeEventListener("transitionend", repaint);
                window.removeEventListener("scroll", repaint, true);
                engine.remove(view);
                delete element.dataset.glassReady;
            },
        };
    }
    return { drive: engine.drive, mount };
}
