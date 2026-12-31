# Glass and motion on the web

One material covers everything that floats: menus, dialogs, sheets, toasts, tooltips and bars. It is CSS only, all of it is in `components/ui/glass.css`, and it paints once and rests. Restyle it there, never on one surface.

## The classes

| Class | For |
| --- | --- |
| `app-glass` | Any floating surface. Alone it is a menu, popover, toast or chart readout |
| `app-glass-panel` | With it, a dialog |
| `app-glass-sheet` | With it, a sheet or drawer. Always solid |
| `app-glass-bar` | With it, a floating bar. `GlassSurface` is that div |
| `app-glass-command` | With `app-glass-panel`, the command palette: denser behind what is typed |
| `app-glass-tip` | With it, a tooltip, dark in both themes |
| `app-glass-dim` | What a dialog or sheet lays over the page. It dims and never blurs, since a blur that size costs every frame |
| `app-track` | The opaque groove a pill travels in |
| `app-pill-rest` | An option that wears the pill itself when no lens travels behind it |

- `app-glass` goes on the element that fades or moves. Inside a parent that is not fully opaque the filter sees nothing, and the blur is missing until the fade ends.
- A popup in the body also needs `app-shell`, which sets the type and resolves the row highlight and the kit's colors there.
- Radius and border can be overridden with a utility. The rest is in no cascade layer and wins over every utility: `shadow-*`, `ring-*` and `bg-*` do nothing on it.
- Inside `app-glass` the muted, quiet, rule, fill and money tokens are deeper than on the page, because the page under the glass can be any color. Use the tokens and text keeps 4.5:1. A raw color does not.
- Never animate the filter, and never put one on something that travels. That is why the pill is opaque.

## When it goes solid

A sheet, a surface inside another, a popup opened over an open surface, and a toast over a dialog or drawer. Also a browser without `backdrop-filter`, and anyone who asks for less transparency, more contrast or forced colors.

The rule for a popup over a surface reads the order in the body, where popups are siblings. It knows an open surface by `data-open` on the `app-glass` element or on the kit's `dialog-viewport` and `drawer-viewport`. A new kind of overlay that wraps its surface needs its wrapper added there, or a menu over it shows glass through glass.

## Pills and lenses

Import from `@/components/ui/glass`. The control owns focus, keyboard, selection and open state. Keep the lens mounted across target changes: the spring that moves it lives in it.

- `TabsList` draws `GlassTabLens` behind the chosen tab, or a bar under it with `variant="line"`. Style either with `indicatorClassName`. The list is positioned and isolated, so the pill sits under the labels.
- `GlassLens` takes `x`, `y`, `width`, `height` in CSS pixels from the positioned parent's top left, `animated`, optional `className` and `kind` (`zoom`, a ring round a chart marker, or `selection`, the pill). On charts pass `animated={useChartMotion().animationDuration !== 0}`. False jumps to the target. Keep the plot and lens under the same positioned, isolated parent.
- For a drag, pass `motionRef={useRef<GlassMotion | null>(null)}` and call its `.to(box)` or `.jump(box)` in handlers. To share one spring across a chart, pass a span ref to `GlassLens`, keep the initial box props stable and write the transform in the spring callback. Pick one owner for each transform.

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

- A dark value set only on `.app-shell` does not reach a token computed on `:root`. The `--glass-*` colors are computed there, so what they mix needs its dark value on `:root[data-theme="dark"]` too.
- A floating bar inside `#main` stands on `--app-dock-floor`, never `--app-bottom-bar`. `#main` is already padded by `--phone-tabs` and sticky stops at that padding, so the bar would clear the tabs twice.
- A new kind of overlay sets `--app-bottom-bar` to `0px`, as `navigation.css` does for sheets, or its pinned footer floats above nothing.
- `.app-shell` paints a background. On a wrapper around a floating surface it shows as a square behind the glass.
- The page colour is `--color-app-page`. `--color-app-bg` is whiter in light mode and shows as a flash on anything drawn over the page.
- `isolate` on a wrapper keeps a card's `z-index` inside that wrapper.
- A typed route transition gives `#main` a picture of its own, painted over everything left in the root picture. What floats over the page needs a `view-transition-name` too, as the phone tab bar has, and it goes on the `app-glass` element itself, or the glass loses the page behind it. Its rules must outlive it, or on a page without the bar its old picture still fades.
- No canvas or shader for the material. Linking one can freeze Chrome and Edge on Windows, and on Linux an empty shader cache can leave every window of the browser without a frame for seconds. Most of that stall leaves the main thread free, so a trace of it looks clean.
