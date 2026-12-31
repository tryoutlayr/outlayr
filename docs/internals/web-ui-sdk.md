# UI SDK on the web

`apps/app` builds its controls on `@ui-sdk/react` and `@ui-sdk/core`, pinned to one exact version. "The kit" below means those two. The docs for the installed version ship in the package: start at `apps/app/node_modules/@ui-sdk/react/docs/llms.txt`, then read the page of the component you use. `apps/app/node_modules/@ui-sdk/core/skills/ui-sdk/SKILL.md` covers building what the kit does not ship. Where that skill asks for a test or a comment on every task, [this repo's rules](../../.claude/CLAUDE.md) win.

## Decisions

- **Screens import `@/components/ui/*`, never `@ui-sdk/react`.** Lint enforces it. A wrapper adds our styles and defaults and passes the part's own props through. An option the part already has (items as data, async results, `presentation="auto"`) is used, not rebuilt. The pure helpers of `@ui-sdk/core` (number formatting, `isComposing`) may be imported anywhere.
- **Popups render into the body.** The kit would otherwise render an open popup beside its trigger. There it counts as a child: the element before it stops matching `last:`, a `divide-y` parent draws a line for it, and a dialog's form nests inside the form around its trigger.
- **A component the kit lacks starts from a `@ui-sdk/core` behavior** (`createReorder`, `createInlineEdit`, `createVirtualizer`), not from pointer and key events.
- **A wrapper's props are `Styled<ComponentProps<typeof Part>>`** (`@/lib/utils`): the part's own props, with `className` as a plain string so `cn` can merge it.

## Adding a popup

Start from a wrapper that exists: `popover.tsx` for free content, `menu-content.tsx` for a menu, `pick.tsx` or `combobox.tsx` for a list with a search field. A new one does all of this:

1. **Place it in the body:** `container={popupContainer}` and `collisionPadding={popupEdge}`, both from `popup-container.ts`. Content that stays in the page while closed (a tooltip, `keepMounted`, `defaultOpen`) takes `container={useHydrated() ? popupContainer : undefined}` (see Traps).
2. **Dress it:** `app-shell` in the class brings the shell's tokens, which the body has none of, and clears what the browser draws on a `popover` element. That leaves overflow, color, background and size neutral, so set them with our classes. The surface itself is [the glass material](./web-glass.md). `ph-no-capture` keeps the popup out of session recordings.
3. **Bound it** with `max-h-(--room-height)` and `max-w-(--room-width)`, never the kit's `--available-*` (see Traps).
4. **Pick the `align` that fits where its button sits.** Near an edge the kit flips the side and slides the popup along its anchor. It never switches `align`.
5. **Move it** with the class `POPUP_MOTION` and a ref from `popup-motion.ts`: `menuMotion` for menus, `popupMotion` for the rest. A list with highlighted rows also takes `highlightList`.
6. **Keep it open while the window is away:** wrap `onOpenChange` of a menu, select or combobox in `ignoreWindowBlur`.
7. **Mind the keys:** `<OverlayHotkeys>` around free content or a menu pauses the page's shortcuts. Arrows stop at the ends of a select (`loop={false}`) and go round in a list with a search field.
8. **A search field in it** takes `pickOnSpace` and `restHighlight` from `list-highlight.ts`, and closes the list on an Enter that has nothing to pick, as `ComboboxInput` does. Ignore keys while `isComposing(event.nativeEvent)`, or an input method's Enter picks a row.
9. **Name its button.** One that opens a list also needs `role="combobox"` and `aria-haspopup="listbox"`: on a plain button, the name hides the chosen value from a screen reader. The kit's combobox trigger is a plain button, so use our `ComboboxTrigger`, which sets both. Style its open state with `data-open`.

Then check, after a full page load: the popup is a child of `body`, a long list ends inside the window, and focus lands where it should after Escape, a pick and a press outside.

## Buttons and colors

- **A `Button` with no `variant` is the filled main action.** A surface has one. Cancel is `secondary`, a quiet button `ghost`, a delete `destructive`.
- **The answers at the end of a dialog or sheet sit in a row with `ACTIONS`,** and what stands apart from them takes `ACTIONS_LEAD` (`actions.ts`). On a phone they share out the width and make the buttons taller. On a desktop each button keeps the size of its `size` prop. So a button there has no width or height class.
- **A button that is saving sets `aria-busy`.** Disabled alone, it goes grey. On an incomplete form leave the save button enabled, so pressing it shows what is missing.
- **Two reds:** `text-destructive` is for deleting and for a field's error, `text-app-danger-text` for late and over the limit. A delete button's fill is `app-danger` with `app-on-danger` on it. `app-well` fills a cancel button and a track.

## Traps

### Placement and size

- **The kit's measurements do not inherit.** Once one popup has mounted, `--available-height` and `--available-width` are registered as non-inheriting for the whole page, so a child that reads them gets nothing. Read `--room-height` and `--room-width`, the copies `popup-motion.css` sets on the popup. The same holds for `--scroll-area-*` and `--drawer-*`: copy the value on the part that carries it. `--anchor-width` and `--transform-origin` inherit as usual.
- **Popups live in the browser's top layer, above every `z-index`.** A portal from another package under an open modal is covered and takes no input. Replace it with the kit's part, or put it in a `popover="manual"` wrapper, open that with `showPopover()` and pass it to `bindPersistentLayer`.

### Mounting

- **Content that stays mounted while closed must not move to the body during hydration.** That is every tooltip, and anything with `keepMounted` or `defaultOpen`. The server writes it in place, React adopts that element, and it never reaches the body. Pass `container={useHydrated() ? popupContainer : undefined}`, as `tooltip.tsx` does. A client navigation does not show the bug; a full load does.
- **`container` takes an element, not a function.** `popupContainer` is `undefined` on the server, so a popup rendered open there renders in place for that pass. Open it after mount.
- **Do not use `DialogViewport`.** When React pauses between render and commit, the content does not see its viewport and opens at 0,0. Center the content itself.

### Open state and focus

- **A handler that refuses a change calls `details.cancel()`.** Ignoring the call leaves the kit's state and yours apart, and it warns in development.
- **The kit returns focus to the opener by itself,** when closing starts, and leaves it alone if another popup has opened since. Set `finalFocus` only when the opener is not where focus belongs.
- **A press outside a menu can leave focus on the body.** The kit gives focus to whatever focusable thing was pressed, and our `main` is one. `Menu` in `menu-content.tsx` puts it back on the trigger.
- **An open dialog makes the body's other children `inert`.** Something of ours that lives in the body and must work above a dialog needs the same wrapper and `bindPersistentLayer`.
- **Sheets and drawers keep `driver="pointer"`.** The kit's default on touch is native scroll snapping: a short slow pull closes the sheet, and a refused one leaves it below the screen.
- **A list keeps the last row the pointer crossed highlighted,** so Enter would pick it over the typed match. `restHighlight` hands the highlight back.

### Selectors and styles

- **State is in the kit's attributes:** `data-open` on a trigger, `data-selected` on a tab or an option, `data-checked`, `data-highlighted`, `data-orientation` (in a class, the variants `data-horizontal:` and `data-vertical:`). A hover color on a tab needs `not-data-selected:`, or it also lands on the selected one.
- **A part keeps its own `data-slot`** (`tabs-tab`, `menu-item`) over one passed to it. **A trigger or close part drawn as our `Button` has `data-slot="button"`,** so `[data-slot=combobox-trigger]` never finds it. To find one element, mark it with an attribute of its own.
- **The kit adds a hidden live region with `role="alert"`** (`data-ui-sdk-announcer`) with the first toast. A query for alerts finds it too.
- **`layer.css` stays the first import in `index.css`.** A layer declared after Tailwind's would beat utilities instead of losing to them.
- **`layer.css` hides every element that has both `data-slot` and `hidden`, with `!important`.** Only `hidden="until-found"` is spared. Our own markup carries `data-slot` too, so no class shows such an element again. Remove the attribute instead.

### On the dev server

- **The first use of a kit entry reloads the page once,** while Vite prepares it. A replay step right after it can fail; run it again before reading it as a bug.

## Code we carry

Some of `components/ui` is adapted from MIT packages that are not installed: shadcn/ui (the first wrappers), `panelui-web` (`table.tsx`, `frame.tsx`, `kpi.tsx`, `day-grid.tsx`, `dialog.tsx`, `alert-dialog.tsx`) and `@tanstack/charts` (`bar-geometry.ts`, `bar-chart.tsx`). Their notices are in `dashboard/settings/about/web-licenses.ts`. The packages the web app ships and the iPhone app does not, or ships in another version, are in `web-licenses.json` beside it, which `vp run licenses` writes from the build and CI checks. An entry goes when the last code from its package goes.
