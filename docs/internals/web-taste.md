# Web taste: the rules every apps/app screen follows

Tokens say what to use. These rules say why. Read this before changing anything a person sees under `apps/app`. [Doop sync](../design/doop-sync.md) maps the canvas onto code (pages, tokens, parts); the [Color by metric frame](https://doop.design/c/X2krsN3eT0?frame=1KYeuu_l8Y) takes precedence over V2 for shared parts, and the [Home parts map](https://doop.design/c/ileol1ZjRy?frame=b4ITpxsCEY) and [period picker](https://doop.design/c/ileol1ZjRy?frame=dLPRIIBOfj) take precedence for Home.

Rules are numbered so a review can cite one. A review comment that applies to more than one screen becomes a new rule here, or a lint rule when a check can catch it.

## Look

1. Tokens only. Type is a `text-app-*` step, corners a `rounded-app-*` step, colour a `--color-app-*` token. No `text-[13px]`, no hex, no Tailwind palette colours.
2. Geist for words, Geist Mono with tabular numbers for every amount, date and count. Use 400 to 600 for the hierarchy. The one exception is Home's hero figure, set in Fraunces (`font-figures`); nothing else uses it.
3. Use the chosen accent for actions, focus and selection. Each view has one primary button.
4. Use income and spend for signed money. Warnings use `--color-app-warn`.
5. Keep net worth blue (`worth`), income green (`income`), spending orange (`trace`) and kept violet (`kept`). The comparison uses a dashed `ghost` line. Category charts use real category colours.
6. Dense over decorative. No card or pill chrome around content that a row or a rule line already groups.
7. No tinted callout box with a coloured left bar. A notice goes inside the structure already there: a status line, a second line under a value, a dimmed row.
8. No light-grey subtitle line above a section, and no uppercase labels.
9. Icons are Hugeicons stroke-rounded. Logos come from the [merchant logo pipeline](../operations/merchant-logos.md), never a grey tile or an invented mark.

Glass belongs on what floats over content or travels over it, such as a floating bar, a popup surface, a selection or a chart lens. Keep text on nearly solid backing, especially in light mode. Figures, rows, tables and panels stay flat and sharp. Use the [shared surfaces and motion](web-glass.md).

## Copy

10. Minimal and in sentence case. No filler, no em dashes.
11. Use the person's own data when they have some: "You kept $1,214.60 in October. Name what it is for."

## Motion

12. Every redesign ships its motion in the same PR: one-shot reveals, enter transitions for panels, rows and numbers, a reduced-motion fallback. CSS first, with the tokens and keyframes at the end of `apps/app/src/index.css`.
13. Motion stops at rest. No spinner, pulse or shimmer. Loading uses the real layout in static skeleton blocks. Progress is a static bar with a figure. Button's `loading` prop draws a spinner, so it stays off.
14. A thing that changes place travels there on the shared spring. Never teleport it. A new target can interrupt the trip at any point. Reduced motion and disabled chart animation land immediately. A segment's content dissolves while its indicator travels. A figure is nearly gone before the next one shows: it never counts up, rolls or overlaps, because each of those shows an amount that is not true. For entry and exit, menus and popovers use `popup-motion.ts`, dialogs fade and scale on the dissolve token, and selects, pickers and date fields open instantly.

## States

15. Empty, once loaded: one short title, one line and the screen's real add verb, with no outlines or ghost rows; static skeletons belong to the pending view only. Real figures still show. A first-run screen may keep one still, aria-hidden sketch of what it will hold (Goals' bars, shown until a month keeps money to project from); it never moves or carries data. Filter and period empties offer their way out (Clear filters, Back to October) instead.
16. Errors keep what loaded and say so in one line with Retry. Offline is a thin bar under the page bar.
17. No screen changes or blocks because there is no account. Each form handles it the way `apps/native` does.

## Page templates

Every route is one of five shapes. A new screen picks one; it never invents a sixth.

| Template | Shape | Screens |
| --- | --- | --- |
| List | Page bar (title, period and filters, one primary), filter row, table in a Frame. A row opens detail. Transactions is a desk: tabs and period in the page bar, a day-grouped list pane, and detail beside it at xl. Below xl the detail is a sheet, and the unselected phone state is the list. | Transactions, Accounts, Recurring, Debts, Installments, Goals, Rules |
| Detail | Full page with a back link in the page bar, a KPI band, then panels. Transactions runs detail in the desk pane, review as a queue mode, and add as a draft in the pane. | Account, budget category, goal, debt, installment plan, saved report |
| Form | Create and edit in a centred dialog, or a right drawer when the form is long. Validation is inline. Destructive confirms are 448 wide, say what is lost, and end with an Undo toast when reversible. | Every create, edit and delete |
| Settings | Settings nav beside cards of key-value rows. | Settings and its sub pages |
| Metrics | A headline, then chart panels. Home's headline is a sentence around the hero figure with the filters inline. Insights puts its sections in header tabs and opens each with a computed sentence (`insights/shell/headline.tsx`) over one chart; selecting a day, line, step or month opens its entries in an inspector docked at xl, a sheet below xl and a drawer on phone. Figures inside sentences use the proportional face with tabular figures, never mono. | Home, Insights |

The page bar is `PageBar` (`apps/app/src/components/dashboard/shell/page-bar.tsx`) on the List, Detail and Metrics templates: an optional back link, the title at `text-app-heading`, an optional subline, actions on the right. Home uses `PeriodLink` inline in its header. Insights draws its own header band (`insights/shell/header.tsx`) with its own week, month and year stepper, because `PeriodLink` writes the `range` param and the Insights span reads only `period`. Other range headings use `PageBar` with the page’s own primary action. On compact screens the title replaces the mobile bar and opens navigation, where Search and Account remain available. Settings, auth, onboarding, import, the Money Manager importer, the paywall and printed reports still draw their own heading.

## Done

A screen is done when it matches its frame on the canvas in dark and light, at desktop and phone width, with its empty, loading and error states, and breaks none of the rules above. A changed header over the old screen is not done.
