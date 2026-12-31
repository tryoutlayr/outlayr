# UI SDK on the web

`apps/app` builds its controls on `@ui-sdk/react` and `@ui-sdk/core`, pinned to one exact version. The docs for that version ship in the package: start at `apps/app/node_modules/@ui-sdk/react/docs/llms.txt`, then read the page of the component you use. `apps/app/node_modules/@ui-sdk/core/skills/ui-sdk/SKILL.md` covers building what the kit does not ship. Where that skill asks for a test or a comment on every task, [this repo's rules](../../.claude/CLAUDE.md) win.

## Decisions

- **Screens import `@/components/ui/*`, never `@ui-sdk/react/*`.** A wrapper adds our styles and defaults and passes the part's own props through. An option the part already has (items as data, async results, `presentation="auto"`) is used, not rebuilt.
- **Popups render into the body.** Every content part passes `container={popupContainer}` from `@/components/ui/popup-container`. UI SDK would otherwise render an open popup beside its trigger. There it counts as a child: the element before it stops matching `last:`, a `divide-y` parent draws a line for it, and a dialog's form nests inside the form around its trigger. It would also inherit that place's text styles and tokens, where ours expect the body's and bring their own `app-shell`.
- **A component the kit lacks starts from a `@ui-sdk/core` behavior** (`createReorder`, `createInlineEdit`, `createVirtualizer`), not from pointer and key events.

## Traps

- **Popups live in the browser's top layer, above every `z-index`.** A portal from another package under an open modal is covered and takes no input. Replace it with the kit's part, or wrap it with `bindPersistentLayer`.
- **`container` takes an element, not a function.** `popupContainer` is `undefined` on the server, so a popup rendered open there renders in place for that pass. Open it after mount.
- **State attributes differ from Base UI's.** A trigger carries `data-open`, not `data-popup-open`. A tab carries `data-selected`, not `data-active`. Orientation is `data-orientation="vertical"`, not `data-vertical`.
- **A part keeps its own `data-slot`** (`tabs-tab`, `menu-item`, `dialog-trigger`) over one passed to it. Select by the part's name, or mark the element with another attribute.
- **`layer.css` stays the first import in `index.css`.** A layer declared after Tailwind's would beat utilities instead of losing to them.
- **`layer.css` hides every element that has both `data-slot` and `hidden`, with `!important`.** Our own markup carries `data-slot` too, so no class shows such an element again. Remove the attribute instead.
