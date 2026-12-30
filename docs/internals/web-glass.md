# Glass and motion on the web

Import from `@/components/ui/glass`. Base UI owns focus, keyboard, selection and open state. Keep the glass mounted across target changes.

- `GlassSurface` is a positioned, isolated div for a floating bar. For an existing popup, make the popup positioned, isolated and transparent, and put `<GlassBackdrop />` first inside it. Keep the popup's radius. Its portal, scroll area, `data-open` and `data-ending-style` stay on the original elements. The backdrop follows the popup through exit.
- `<TabsList glass>` uses `GlassTabLens` in place of the default indicator. In a raw Base UI list, put one `<GlassTabLens />` inside a positioned, isolated list. The indicator uses Base UI's prehydration measurements. Put the labels and the lens under the same positioned, isolated parent. Keep labels in normal stacking order. The canvas covers them during travel, then drops behind the original text at rest.
- A resting selection is the CSS pill alone. The canvas shows only while it travels, and never inside a popup scaled by more than a pixel. As it leaves it clears, lifts and swells by 5 px a side, past the edge of its track, and it settles back after it lands. A track that clips or scrolls limits the swell to its own padding, so leave its `overflow` visible or give it 5 px. A clipping ancestor still cuts the pill. Never animate the pill's colour, shadow or size yourself.
- `GlassLens` takes `x`, `y`, `width`, `height` in CSS pixels from the positioned parent's top left, `animated`, optional `className` and `kind` (`zoom` by default, `selection` for a moving highlight). On charts pass `animated={useChartMotion().animationDuration !== 0}`. False keeps CSS and jumps to the target. Keep the plot and lens under the same positioned, isolated parent. Mark foreground readouts `data-glass-skip` to exclude them from the snapshot.

For a drag, pass `motionRef={useRef<GlassMotion | null>(null)}` and call its `.to(box)` or `.jump(box)` in handlers. To share one spring across a chart, pass a span ref to `GlassLens`, keep the initial box props stable, write the transform in the spring callback and call `repaintGlass(node, speed)` from `@/lib/glass/load`. The callback's second argument is the speed that lifts a travelling selection and lets it settle. Pick one owner for each transform.

## Two clocks cost a frame

`createSpring(initial, preset, write)` from `@/lib/spring` takes a flat record of numbers. Call `.to(next)` with the same keys, `.jump(next)` for an instant change and `.stop()` on cleanup. Write transforms, CSS variables or SVG attributes directly from the callback. The frame object is reused. Use `track` under a pointer, `settle` for a selection and `glide` for a larger move. Share the spring between related marks. A second animation loop or a CSS transition on those properties trails the pointer. React supplies the initial geometry only. Writing the destination as an inline style on every render makes it flash for a frame before the spring catches up.

## Who moves what

- `@/lib/dissolve` is the one place for fades that run on time. It starts from the opacity on screen, turns around when interrupted, and holds new content back until the old is nearly gone, so two amounts are never both readable. `ChangingAmount` uses it for a lone figure and `SwapText` for a label or a sentence.
- `@/components/ui/flow-motion` is for steps, forms, dialogs and notices: `flowMotion` on a block, `flowInside` where something else owns the height, `flowMotionFrom(name)` when each step mounts again. Direct children, and those of a `form` or `[data-flow-group]`, glide.
- `@/lib/reflow` is for rows that change place across a whole page, followed by `data-flow` key.
- Never put both on one element or one inside the other's rows: each writes `translate`, so they fight.
- The entry pane beside the list has its own value (`transactions/split-motion.ts`), opacity included, because pane, rows and row parts must turn around together.

## Traps in motion

- An animation with fill `both` stops every later CSS transition on that property in Chromium. Use `backwards`.
- When React moves a node, every CSS entrance inside it plays again and every running transition is cancelled. Script animations carry on.
- Once React removes a node the browser forgets how far its CSS animation had come. A script animation stays readable, and a copy without that opacity flashes.
- What CSS hides measures 0,0. Treat hidden as absent, or it flies in from the corner of the page.
- `z-index` does nothing on a row moved with `translate` unless it is also `position: relative`.
- `offsetWidth` rounds, so a label or a copy sized with it can wrap. Use `getBoundingClientRect().width`, or the computed width inside something scaled.
- `:not(:only-child)` matches nothing on a `::view-transition-*` layer in Chromium, and says nothing about it. Style the pair first and undo it under `:only-child`, or the old copy stays on top.
- `key={tab}` around a whole screen also mounts its tabs and header again. Key the content only.
- Every sort needs a tie break by id. Server and browser hold rows in a different order, so equal rows swap places on hydration.
- A sheet mounted already open has nowhere to slide from. Mount it closed, open it after, and unmount it on `onOpenChangeComplete(false)`.
- Decide an entrance at mount. `useChartMotion` turns on after hydration, and reading it later plays the entrance over a finished chart.
- Fold variables go on the `[data-fold]` parts only. On the wrapper they restyle the whole page on every frame.
- Taking bottom padding away at once snaps a list that is scrolled to its end. Ease it.
- Measure a highlight on every frame. Stills cannot show one that snaps. A recorder that steps the clock must pause animations as they are created, or fades look like flashes.

## Traps in floating surfaces

- A floating bar inside `#main` stands on `--app-dock-floor`, never `--app-bottom-bar`. `#main` is already padded by `--phone-tabs` and sticky stops at that padding, so the bar would clear the tabs twice.
- A new kind of overlay sets `--app-bottom-bar` to `0px`, as `navigation.css` does for sheets, or its pinned footer floats above nothing.
- `.app-shell` paints a background. On a wrapper around a floating surface it shows as a square behind the glass.
- The page colour is `--color-app-page`. `--color-app-bg` is whiter in light mode and shows as a flash on anything drawn over the page.
- `[data-glass]` sets `box-shadow`, so `ring-*` does nothing on it. Use `outline`.
- `isolate` on a wrapper keeps a card's `z-index` inside that wrapper.
- If you hide the canvas yourself, hide the light rim (`::after`) too. Hide a zoom lens with `visibility` at full size: `display: none` loses its glass view.

## What the lens sees

The snapshot serialises an inline SVG as a separate image. It inlines computed fill and stroke, but a gradient stop loses inherited CSS variables. Set `style={{ color: "var(--color-app-trace)" }}` on the root SVG and `stopColor="currentColor"` on each stop. Keep the gradient definition in that SVG. The snapshot caches by SVG element, colour, theme and size. Pass a new string or number as the lens's `revision` when the path changes at the same size. This refreshes the cached SVG without replacing the lens. Use a canvas for continuously changing pixels. Shadows, pseudo-elements and filters are unreliable snapshot inputs.

One inline SVG is one image, so `data-glass-skip` on something inside it does nothing. What the lens must leave out needs an SVG of its own. SVG text loses its classes: give it an inline font family and size with fallbacks. Recharts wraps the plot in a box without a size, which the snapshot skips.

In light mode the engine's `reflection` and `inner` shading stay at 0 and saturation at 1. That shading keeps the blue in white while it takes out red and green, so a warm page turns grey under the lens. `glass.css` draws the light rim and bevel from our tokens above the canvas instead. A lens shows the page through a clear middle, over the nearest opaque background among its ancestors. A floating surface keeps its own near-solid tint, so what is behind it shows only faintly. Never add a fill to make glass stand out in light: the rim, the shadow below and the bend do that.

## Budget and fallback

The [pinned renderer](../../apps/app/vendor/liquid-glass/README.md) loads once after paint during idle time. A single WebGL2 context serves four visible views. Glass inside a Base UI portal gets priority, newest first. The observer still counts a lens under `visibility: hidden` as visible, so call `restGlass(node, true)` from `@/lib/glass/load` while it is hidden and `restGlass(node, false)` as it shows. It then stays drawn only in a slot nothing on screen wants. `data-open` is no test for an overlay, because an open accordion has it too. Other views keep their CSS geometry until a slot opens. In a synthetic inner scroll on Chromium SwiftShader at 4× CPU slowdown, four floating surfaces took 10 ms median in frame callbacks and eight took 18.4 ms, before browser paint. Scroll capture matters because the shell scrolls inside `#main`.

Missing WebGL2, context loss, blocked storage, reduced motion or reduced transparency leave the CSS surface in place. A surviving `outlayr:glass-compiling` marker in the tab's `sessionStorage` skips one load after a crash. Never import the engine statically from a route.

## Windows and desktop Linux stay on CSS

`glassFreezes` in `@/lib/glass/load` keeps the renderer from loading on both. A user agent that names Android says Linux too and keeps its glass. An Android tablet whose Chrome asks for desktop sites sends a desktop Linux user agent, so it gets the CSS surface.

- Windows: Chrome and Edge froze linking the shaders on Windows 10 ([upstream #182](https://github.com/bilalgursen/liquid-glass/issues/182)).
- Linux: Chrome compiles the shaders in its GPU process, which draws for every tab and window. In headed Chrome 158 on Mesa's software driver through ANGLE's OpenGL backend, with an empty shader cache, opening the first glass left every window of the browser without a frame for 3 s, 2 s, 21 s and 6 s of the next 36 s, with no further input. The page's main thread was blocked for the first 2 to 3 s of that and free for the rest. A reload hides it, because Mesa keeps compiled shaders on disk. New accounts met it on the currency picker in onboarding, their first glass.
- Headless Chrome 158 on a machine without a GPU draws WebGL with SwiftShader through ANGLE's Vulkan backend and offers no `KHR_parallel_shader_compile`. The engine then builds its largest program, and each copy out of the WebGL canvas blocked the main thread: 2 s for the first frame, 0.2 to 0.4 s for each one after.

Turn a platform back on only after timing a first glass on real hardware with an empty shader cache. On Linux, start Chrome with `MESA_SHADER_CACHE_DIR` set to a new folder. Watch the gap between animation frames, in a second window too, not long tasks: most of the stall leaves the main thread free. To test locally, set `localStorage["outlayr:glass-force"] = "1"` and reload. Remove that key afterwards. Headless Chrome on Linux counts as desktop Linux, so a proof screenshot taken there shows the CSS surface.
