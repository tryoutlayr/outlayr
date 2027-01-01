# Library traps

Library behavior that breaks code far from where we first hit it.

## SQLite and Drizzle

- **drizzle 1.0 cannot adopt an Expo migration log**, and `legacy-migration-names.ts` is frozen: it never grows. Migration folder names are `<YYYYMMDDHHMMSS>_<NNNN>_<tag>` so same-second migrations still sort in shipped order. Never roll an update back to a pre-1.0 bundle: 1.0 stamps migrations it applies with their folder second, so 0.45 re-runs 0034 to 0037 on a device 1.0 migrated past 0033 and fails on duplicate columns.
- **drizzle 1.0 wraps driver errors.** A failed statement is a `DrizzleQueryError` whose `cause` is the driver error, so assert on `cause.cause` and show `cause.message`, not the wrapper's SQL. A set operation (`unionAll`) needs every raw `sql` field in its arms aliased with `.as()`.
- **No ANALYZE.** SQLite then takes `col IS NULL` for a selective probe, so a full index on a mostly-null column beats the `date` indexes on every live-row query. Index such columns with a partial index.

## Styling

- **Opacity modifiers on theme colors.** Uniwind compiles `bg-tint/13` to `color-mix(in srgb, unset 13%, transparent)`, which is rejected at runtime. Mix the alpha in code (`apps/native/src/components/sentence/sentence-wash.tsx`) or declare a literal token (`--rail-over` in `apps/native/global.css`).
- **`withUniwind` runs once per component.** Every wrapper lives in `apps/native/src/components/styled.ts`; React Native and Reanimated components take `className` already. A wrapped `GlassView` renders no glass at all: import it from `expo-glass-effect` and size it with `style`.
- **PanelUI's disabled dim never lands.** Its `AnimatedPressable` writes `opacity` every frame, which beats a static class (other classes apply). Dim a wrapper instead (`apps/native/src/components/editor-cta.tsx`).
- **Long-cached web images never change in place.** Badges and logos keep their URL for a year (`FILE_CACHE` in `apps/site/src/server/headers.ts`), so a redrawn file ships under a new name.

## Native UI

- **`@expo/ui`'s SwiftUI `List` is not virtualized.** It mounts every child, so long lists use a virtualized list.
- **Reanimated 4.7.1 mounts React's updates in the middle of a draw, in Android sheets.** An SVG sends a layout event from its first draw, and Reanimated answers by committing. Its check for a draw sees only the activity's window, and a Compose sheet or a `Modal` has its own, so a view can go while its parent is drawn: `NullPointerException`, `mViewFlags`, `ViewGroup.dispatchDraw` ([#11151](https://github.com/software-mansion/react-native-reanimated/issues/11151)). `patches/react-native-reanimated@4.7.1.patch` carries the fix, [#11314](https://github.com/software-mansion/react-native-reanimated/pull/11314), and the part of [#11325](https://github.com/software-mansion/react-native-reanimated/pull/11325) it builds on. From 4.8.1 on, that part of the patch goes. Its other part, entrances that stay invisible, stays until a release holds [#12055](https://github.com/software-mansion/react-native-reanimated/pull/12055).

## Routing and build

- **Intlayer blocks `*.content.*` in Metro.** A value import resolves under tsc and tsx, then fails to bundle; it once reached a device build. Import content files as types only (`apps/native/src/i18n/catalog.ts`).
- **Metro prefers `name.ts` over `name.android.tsx`.** It tries every platform of one extension before the next extension, so a `.ts` file for iOS hides a `.android.tsx` beside it. Give both files the same extension.
- **`usePreventRemove` does nothing in a `screenLayout`.** The router provides it inside the page, so a layout registers with the parent route and the page still closes. Wrap the page in its route file.
- **`vp build` and `vp dev` both write `apps/app/.intlayer`.** A build while the dev server runs in the same worktree leaves that server hanging. Stop it first.
- **`scripts/drive.ts` uses whatever backend answers on the worktree's saved port**, even another worktree's. Check the working directory of the process on that port before you sign up or seed.
- **The boot check wants the `VITE_CONVEX_URL` and `VITE_CONVEX_SITE_URL` of the build.** It only names the first when they are missing.

## Web app

UI SDK's own traps, and what a new popup must do, are in [UI SDK on the web](./web-ui-sdk.md).

- **TanStack `Link` marks a parent route as current while a child is open.** Pass `activeOptions={{ exact: true }}` where only one may be.
- **A page and its skeleton that load the same text suspend together.** Keep the `Suspense` around the page in `shell.tsx`, or the navigation vanishes on a first visit.
- **`focusout` fires before `focusin`.** Ignore it while `relatedTarget` is still inside.
- **Recharts replaces a line's path element on every data change.** Motion state lives above the curve, and the dots are in a separate layer.
- **`.app-shell` sets `color` outside any layer**, which beats every text utility on the same element. The rules in `popup-motion.css` beat `transition-none` the same way, so use Popover's `instant`.
- **Playwright's clipped screenshots can show a scrap of glass that is not there.** Capture the full frame and crop it afterwards.

## EmDash on the marketing site

- **Local D1 gets the seed once.** The first dev request applies `apps/site/seed/seed.json` and generates `emdash-env.d.ts`. Editing the seed later does not migrate a populated database. EmDash syncs translations at the field level, so a date, PR number or URL inside a translated repeater or block must travel with its row during imports.
- **Keep the Node prerender separate.** The screens endpoint reads files with Node. EmDash middleware imports Worker bindings, so the prerender build skips it. Pages that read D1 must export `prerender = false`.
