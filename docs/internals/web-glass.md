# Glass and motion on the web

Import from `@/components/ui/glass`. The control owns focus, keyboard, selection and open state. Keep the glass mounted across target changes: the spring that moves it lives in it.

The material is CSS only, and all of it is in `glass.css`: the fill, rim and shadow of a `surface` (behind a popup or a bar), of a `selection` (the pill behind a chosen item) and of a `zoom` lens (a ring round a chart marker, with no fill). Restyle it there. The fill is the element's `color`, painted through `currentColor`, so a popup picks its own by setting `color` on its surface, as `popup-motion.css` does.

- `GlassSurface` is a positioned, isolated div for a floating bar. For an existing popup, make the popup positioned, isolated and transparent, and put `<GlassBackdrop />` first inside it. Keep the popup's radius, which the surface inherits. Its portal, scroll area, `data-open` and `data-ending-style` stay on the original elements. The backdrop follows the popup through exit.
- `TabsList` draws `GlassTabLens` behind the chosen tab, or a bar under it with `variant="line"`. Style either with `indicatorClassName`. The list is positioned and isolated and the labels keep their normal stacking order, so the pill sits under them.
- `GlassLens` takes `x`, `y`, `width`, `height` in CSS pixels from the positioned parent's top left, `animated`, optional `className` and `kind` (`zoom` by default, `selection` for a moving highlight). On charts pass `animated={useChartMotion().animationDuration !== 0}`. False jumps to the target. Keep the plot and lens under the same positioned, isolated parent.

For a drag, pass `motionRef={useRef<GlassMotion | null>(null)}` and call its `.to(box)` or `.jump(box)` in handlers. To share one spring across a chart, pass a span ref to `GlassLens`, keep the initial box props stable and write the transform in the spring callback. Pick one owner for each transform.

## The tab marker follows the kit

- UI SDK measures the chosen tab and writes its box on the indicator's inline style, as `--active-tab-left`, `-top`, `-width` and `-height`, with `data-visible` beside them. It reports that nowhere else: no state, no callback. `GlassTabLens` watches the style with a `MutationObserver` and hands each box to the spring. Do not place the pill from those variables in CSS as well: they jump and the spring travels.
- With nothing chosen the kit removes the variables. The pill goes at once and comes back in place with the next choice.
- The kit measures only in the browser, so the server's page has no marker to show. Until the list has `data-measured` the chosen tab draws its own, `GlassTabRest` or the bar in `tabs.tsx`. `GlassTabLens` sets the attribute for a pill and `observeSelection` for a bar. The two markers must cover the same box, or every load twitches.
- The tab's own marker is placed by layout alone. A transform or a `clip-path` is not snapped to whole pixels: a 2 px bar on a tab at a fractional height spread over three rows. It reaches the tab's border box by taking the tab's border widths (`border-width: inherit`), because some tabs have a border and some have none.
- The kit scrolls a newly chosen tab into view at once, and no option turns that off. `observeSelection` puts the list back where it was last painted and glides from there. Without that the pill travels while its strip jumps.
- The kit skips a list that `checkVisibility()` calls hidden and measures it when it shows, so one of a `hidden md:flex` pair gets its pill then. It also leaves the old box on a list that hides. `GlassTabLens` clears it, or the pill would come back on the old tab and travel to the new one.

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
- `glass.css` is in no cascade layer, so it wins over every utility. `[data-glass]` sets `box-shadow`, so `ring-*` and `shadow-*` do nothing on it. Use `outline`, or mark the utility important.
- `isolate` on a wrapper keeps a card's `z-index` inside that wrapper.
- A typed route transition gives `#main` a picture of its own, painted over everything left in the root picture. What floats over the page needs a `view-transition-name` too, as the phone tab bar has. Its rules must outlive it, or on a page without the bar its old picture still fades.

## No canvas

Until Dec 30, 2026 a WebGL engine drew the glass (#1595), everywhere but Windows and desktop Linux. Linking its shaders froze Chrome and Edge on Windows 10. On Linux a first glass with an empty shader cache left every window of the browser without a frame for up to 21 s. Everyone now gets the one CSS material. Before any canvas or shader comes back, time a first paint on real hardware with an empty shader cache and watch the gap between animation frames, in a second window too: most of that stall left the main thread free.
