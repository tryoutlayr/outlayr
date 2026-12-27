# Glass and motion on the web

Import from `@/components/ui/glass`. Base UI owns focus, keyboard, selection and open state. Keep the glass mounted across target changes.

- `GlassSurface` is a positioned, isolated div for a floating bar. For an existing popup, make the popup positioned, isolated and transparent, and put `<GlassBackdrop />` first inside it. Keep the popup's radius. Its portal, scroll area, `data-open` and `data-ending-style` stay on the original elements. The backdrop follows the popup through exit.
- `<TabsList glass>` uses `GlassTabLens` in place of the default indicator. In a raw Base UI list, put one `<GlassTabLens />` inside a positioned, isolated list. The indicator uses Base UI's prehydration measurements. Put the labels and the lens under the same positioned, isolated parent. Keep labels in normal stacking order. The canvas covers them during travel, then drops behind the original text at rest.
- A resting selection is the CSS pill alone. The canvas shows only while it travels, and never inside a popup scaled by more than a pixel. As it leaves it clears, lifts and swells by up to 5 px a side, limited by the track's padding, and it settles back after it lands. Give the track 3 to 5 px of padding and never animate the pill's colour, shadow or size yourself.
- `GlassLens` takes `x`, `y`, `width`, `height` in CSS pixels from the positioned parent's top left, `animated`, optional `className` and `kind` (`zoom` by default, `selection` for a moving highlight). On charts pass `animated={useChartMotion().animationDuration !== 0}`. False keeps CSS and jumps to the target. Keep the plot and lens under the same positioned, isolated parent. Mark foreground readouts `data-glass-skip` to exclude them from the snapshot.

For a drag, pass `motionRef={useRef<GlassMotion | null>(null)}` and call its `.to(box)` or `.jump(box)` in handlers. To share one spring across a chart, pass a span ref to `GlassLens`, keep the initial box props stable, write the transform in the spring callback and call `repaintGlass(node, speed)` from `@/lib/glass/load`. The callback's second argument is the speed that lifts a travelling selection and lets it settle. Pick one owner for each transform.

## Two clocks cost a frame

`createSpring(initial, preset, write)` from `@/lib/spring` takes a flat record of numbers. Call `.to(next)` with the same keys, `.jump(next)` for an instant change and `.stop()` on cleanup. Write transforms, CSS variables or SVG attributes directly from the callback. The frame object is reused. Use `track` under a pointer, `settle` for a selection and `glide` for a larger move. Share the spring between related marks. A second animation loop or a CSS transition on those properties trails the pointer. React supplies the initial geometry only. Writing the destination as an inline style on every render makes it flash for a frame before the spring catches up.

## What the lens sees

The snapshot serialises an inline SVG as a separate image. It inlines computed fill and stroke, but a gradient stop loses inherited CSS variables. Set `style={{ color: "var(--color-app-trace)" }}` on the root SVG and `stopColor="currentColor"` on each stop. Keep the gradient definition in that SVG. The snapshot caches by SVG element, colour, theme and size. Pass a new string or number as the lens's `revision` when the path changes at the same size. This refreshes the cached SVG without replacing the lens. Use a canvas for continuously changing pixels. Shadows, pseudo-elements and filters are unreliable snapshot inputs.

In light mode the engine's `reflection` and `inner` shading stay at 0 and saturation at 1. That shading keeps the blue in white while it takes out red and green, so a warm page turns grey under the lens. `glass.css` draws the light rim and bevel from our tokens above the canvas, and the middle shows the page's exact colour. Never add a fill to make glass stand out in light: the rim, the shadow below and the bend do that.

## Budget and fallback

The [pinned renderer](../../apps/app/vendor/liquid-glass/README.md) loads once after paint during idle time. A single WebGL2 context serves four visible views. Glass inside a Base UI portal gets priority, newest first. `data-open` is no test for an overlay, because an open accordion has it too. Other views keep their CSS geometry until a slot opens. In a synthetic inner scroll on Chromium SwiftShader at 4× CPU slowdown, four floating surfaces took 10 ms median in frame callbacks and eight took 18.4 ms, before browser paint. Scroll capture matters because the shell scrolls inside `#main`.

Missing WebGL2, context loss, blocked storage, reduced motion or reduced transparency leave the CSS surface in place. A surviving `outlayr:glass-compiling` marker in the tab's `sessionStorage` skips one load after a crash. Keep Windows disabled until [upstream #182](https://github.com/bilalgursen/liquid-glass/issues/182) is verified on hardware. For a local Windows test, set `localStorage["outlayr:glass-force"] = "1"` and reload. Remove that key afterwards. Never import the engine statically from a route.
