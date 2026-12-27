# Doop sync: the web app's design contract

[Color by metric](https://doop.design/c/X2krsN3eT0?frame=1KYeuu_l8Y) defines the shared web shell, controls and dashboard. See [compact navigation](https://doop.design/c/X2krsN3eT0?frame=lW0jSJYkxm), [components](https://doop.design/c/X2krsN3eT0?page=8kGeC1XAdM) and [floating drawers](https://doop.design/c/X2krsN3eT0?frame=VbyOet3bCm). Keep [V2](https://doop.design/c/ileol1ZjRy) for screens the new canvas does not cover.

## Where things live

- `apps/app/src/web-tokens.css` extends the base scale in `packages/shared/src/tokens.css`. Keep web palette changes in the app file so native and the site previews stay independent.
- `apps/app/src/index.css` maps the tokens onto PanelUI. Every portaled surface needs `app-shell` to pick up those mappings. The toast viewport gets them too.
- `accentCss` sets the user's accent at the root. Nested shells and portals inherit it in light and dark. Keep the system colors independent of this choice.
- The app wraps PanelUI parts in `apps/app/src/components/ui/` for shared behavior. Motion uses the shared durations, the keyframes in `index.css` and the router helper in `lib/motion.ts`.

## Colour tokens

Use `bg-app-*`, `text-app-*` and `border-app-*` utilities or the corresponding `--color-app-*` variables in charts.

| Role | Tokens |
| --- | --- |
| Workspace, page, panel, soft fill | `rail`, `bg`, `group`, `fill` |
| Separators, control edges | `rule`, `edge` |
| Primary, secondary and quiet text | `ink`, `muted`, `quiet` |
| Primary action, its label, selected background | `tint`, `on-tint`, `selected` |
| Net worth, income, spending trace, kept | `worth`, `income`, `trace`, `kept` |
| Signed outflow, comparison line | `spend`, `ghost` |

Keep the comparison dashed and label each series. Category charts take their colors from the ledger. Use `.app-panel` for a grouped surface and `.app-control` for an outlined action. The desktop shell owns the page border and scroll pane. Each page supplies its own gutter.

## Type, radius, spacing and shadow

The named steps from `text-app-micro` through `text-app-display` use Geist. Use `.dash-figure` for tabular Geist Mono. Keep the scale in sync with `app-text-scale` in the Oxlint plugin and the text group in `apps/app/src/lib/utils.ts`.

Shadows are plain custom properties, not `@theme` entries, because Tailwind inlines a theme shadow's literal value and the dark scope could not reach it. Use them as `shadow-(--shadow-app-popover)` or `var()`.

`apps/app/src/lib/utils.ts` registers the `app-` scales with tailwind-merge, so `cn()` resolves `text-muted-foreground text-app-label` and `h-9 h-app-control` correctly. PanelUI merges a part's `className` with its own tailwind-merge, which does not know these names: on a PanelUI part, `text-app-*` beside a text colour drops one of the two, and `rounded-app-*` or `h-app-*` beside the part's own radius or height is decided by CSS order. Put type tokens on an element you own until PanelUI takes a merge config.

## Motion

The canvas names five transitions. The code spells them the same way.

| Canvas name  | Where the canvas uses it                       | Duration token                         | Easing token          | In code |
| ------------ | ---------------------------------------------- | -------------------------------------- | --------------------- | ------- |
| `push-left`  | Drill-down. Back plays it in reverse.          | `--duration-app-push` (450ms)          | `--ease-app-slide`    | Router: `viewTransition("push-left")`, and `{ back: true }` for back. Element: `data-motion="push-left"`, plus `data-back`. |
| `slide-up`   | A sheet coming in, a speed dial opening        | `--duration-app-slide` (450ms)         | `--ease-app-slide`    | PanelUI Sheet. Element: `data-motion="slide-up"`. |
| `slide-down` | A sheet going out                              | `--duration-app-slide` (450ms)         | `--ease-app-slide`    | PanelUI Sheet. Element: `data-motion="slide-down"`. |
| `dissolve`   | A segment swap                                 | `--duration-app-dissolve` (200ms)      | `--ease-app-dissolve` | Router: `viewTransition("dissolve")`. Element: `data-motion="dissolve"`. |
| `instant`    | Menus, period and filter menus                 | `--duration-app-instant` (0ms)         | none                  | `MenuContent`. Router: `viewTransition("instant")` returns `false`. Element: `data-motion="instant"`. |

- **Code-side tokens:** the canvas has no names for these, so they stay out of the table. `--duration-app-press` (140ms) is press feedback, hover and state colour, and exits; it is also Tailwind's default transition timing in `apps/app`. `--duration-app-reveal` (480ms) is a one-time hero reveal. `--ease-app-settle` with `--duration-app-settle` (400ms) is a sampled spring with one 3% overshoot, for a control that lands (the radio dot). No other literal durations: a new one picks the nearest token.
- **Press and state changes:** buttons give `scale-[0.97]` under the finger, only under `motion-safe`. A label that changes state ("Send" to "Sending…", a plan's price) goes through `SwapText`, which crossfades the two in one grid cell.
- **Tabs:** the active background or underline is one `Tabs.Indicator` that slides between tabs. Style it with `indicatorClassName` on `TabsList`, not `data-active:bg-*` on the trigger.
- **Lists that lose a row:** animate transforms, not `grid-template-rows` or height. The review queue lifts the reviewed row out of the flow and slides the rows below with `liftAndClose` in `lib/flip.ts`.
- **Native:** springs come from `SPRING` in `apps/native/src/theme/motion.ts` (`press`, `snappy`, `gentle`, `settle`), physical so a SwiftUI view can match them through `swiftUISpring`. Curves are `EASE_OUT` and `EASE_DISSOLVE`; never ease-in-out on something that moves.
- **Values:** the canvas names the transitions but gives no timing. The durations and easings are what PanelUI already ships: Sheet's 450ms `cubic-bezier(0.32, 0.72, 0, 1)` and Dialog's 200ms `cubic-bezier(0.2, 0, 0, 1)`. `push-left` reuses the slide timing.
- **Reduced motion:** under `prefers-reduced-motion: reduce`, every duration token is 0ms, and a global rule at the end of `index.css` zeroes every animation and transition, PanelUI's own included. Everything plays as `instant`.
- **Route transitions:** they animate the content pane (`app-content`) only. The sidebar holds still.
- **No looping motion:** web-app-v2 forbids anything that keeps repainting, so there are no spinners, pulse or shimmer. A skeleton is a static block on the raised surface, and progress is a static bar with a figure.
- **`useTransition`:** it is not used as a name because it would shadow React's hook. The router helper is `viewTransition`.

## Primitives

| Part         | Use                                                    | Notes                                                                                                   |
| ------------ | ------------------------------------------------------ | ------------------------------------------------------------------------------------------------------- |
| Button       | `panelui-web/button`                                   | Text button sizes are 32, 34 and 44px. Do not use `loading`: it draws a spinner. |
| IconButton   | `@/components/ui/icon-button`                          | A Hugeicon and a required `label`. Sizes `sm`, `md`, `lg` are 32, 36 and 44. Ghost by default.          |
| Input, Field | `@/components/ui/text-field`                           | Field, Label, Input, description and error in one. Use `panelui-web/field` and `/input` directly for anything else. |
| Money        | `@/components/ui/money-field`                          | PanelUI CurrencyInput with the app's currencies, number locale and translated labels.                  |
| Card         | `panelui-web/frame`                                    | The canvas's Frame family: `default`, `plain`, `band` (CardFrame) and `inset`.                          |
| Dialog       | `@/components/ui/dialog-content` inside `Dialog`       | Carries the shell's tokens into the portal. Create and edit open in a dialog.                           |
| Sheet        | `@/components/ui/sheet-content` inside `Sheet`         | Floating detail leaves 16px on three sides. Compact sheets open from the bottom inside safe areas. Keep docked panes inline. |
| Menu         | `@/components/ui/menu-content` inside `Menu`           | Carries the shell's tokens and opens `instant`. Menus are 224 to 288px wide.                            |
| Select       | `@/components/ui/select-content` inside `Select`       | Anchored below the trigger on the same float surface, instant.                                          |
| Popover      | `@/components/ui/popover`                              | The menu surface with an optional title row and footer.                                                 |
| Tooltip      | `@/components/ui/tooltip` inside `Tooltip`             | Ink label, no arrow, with panelui's 500ms provider timing.                                              |
| Confirm      | `@/components/ui/confirm-dialog`                       | PanelUI AlertDialog with the shell's tokens. Deleting an entry and the session expiry use it.           |
| Tabs         | `@/components/ui/tabs`                                 | One glass selection that slides, or a travelling underline with `variant="line"`. A segment swap is `dissolve`. |
| Toast        | `panelui-web/toast`                                    | The viewport sits outside the shell and gets the same token scope.                                      |
| Table        | `panelui-web/table`                                    |                                                                                                         |


### Amount fields outside MoneyField

These use a bare `inputMode="decimal"` input and stay as they are: `onboarding/first-entry.tsx` (an amount slot inside the sentence), `transactions/filter-row.tsx` (the amount filter), `settings/currency-converter.tsx` (a converter, closer to Exchange) and the unreadable-amount fix in `import/file-done.tsx` (raw cell text the parser reads again, inside a 128 wide table cell). The transfer flow already uses Exchange.

## Off contract

Known and left for the screen phases:

- **Raw controls:** the account sheet's sign-out row stays a raw `<button>` until there is a row part, because Button's ghost hover and weight would change the row.
