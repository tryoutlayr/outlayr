---
name: verify
description: Prove an apps/native change works on a real device, or an apps/app change in a signed-in browser, by replaying its feature from that app's src/features.ts and saving a screenshot. Use after a change that a user can see or touch, before filing its PR, and when asked to "verify", "prove it on device" or "attach proof".
---

# Verify

A passing suite proves the data layer, not the screen. Every feature a diff touches gets replayed on a device, and the PR carries the proof.

## The feature map

`apps/native/src/features.ts` lists what a user can reach: the words they use for it (`says`), the route it starts on (`link`, a typed expo-router `Href`, so a renamed route fails `check-types`), the steps, and what the run proves.

- Find the features your diff touches by route or by `says`.
- A feature your change adds or moves gets an entry, or an updated one, in the same PR.
- A sheet or screen that only opens on server state (a policy notice, an app update, the AI consent prompt) gets a fixture in the dev-only `/dev/sheets` route, and its entry links there. Like every route it sits behind onboarding, so finish onboarding on a fresh install before replaying one.
- Steps target what a user sees: `label="..."` from the English copy in `src/content`, or a `testID` as `id="..."`. `see` waits for text to appear; that wait is the assertion.
- An `onboarding-*` entry needs an install that has not finished onboarding; after that the guard keeps those routes shut.
- `relaunch` closes the app, opens it cold and waits for its text, for anything that has to outlive a restart. A dev client loads its whole bundle again, so each one can take a minute.

## Run it

1. Get a device the way the repo's device rules say: in T3, `device_open` on the Simlock host, which returns an `agent-device` command bound to that device. Have the dev client running against your Metro first. A Metro started with `CI=1` does not watch files, so a local edit never reaches the device.
2. Replay the feature, passing the session flags from that command after `--`:

   ```sh
   cd apps/native && node --import tsx scripts/verify.ts <feature> -- --session <session> [--config <file>]
   ```

   It writes the replay script and `<feature>.png` under `$TMPDIR/outlayr-verify/<feature>/` and prints both paths.
3. On a divergence, agent-device prints the screen and ranked selector suggestions. Fix the app or the entry, not the wait.
4. Look at the screenshot before you claim anything. On Android, check that the last button or row sits above the navigation bar. Then attach it to the PR with `gh pr edit <n> --attach <png>`.

## Android: three-button navigation

Many Android phones keep the back, home and recents buttons, and that bar is about twice as tall as the gesture pill. The app is edge-to-edge, so anything that skips the bottom inset lands behind those buttons and taps hit the system instead.

- `verify.ts` switches the session's Android device to three-button navigation before every replay, through `simlock adb`. It fails when the session's emulator is on another Simlock worker; lease one on this machine.
- Any change to a sheet, a footer, a pinned button or the end of a list is replayed on Android as well as iOS, on a Small Phone when the content is tall.
- A sheet pads by the inset from `useSheetInsets`; a full-screen list pads its content by `insets.bottom` plus its own margin, never a fixed number.
- A keypad above a pinned button passes `fill` to `AmountNumpad` inside a ScrollView that fills the room, so Android shrinks the keys instead of scrolling rows away.

Never close the app with `agent-device close`: it ends the lease.

## Web (apps/app)

`apps/app/src/features.ts` is the web map: the same fields, with `link` typed against the generated route tree.

```sh
cd apps/app && vpx scripts/drive.ts <feature> [--phone] [--hold]
```

- It uses the `convex dev` running in `packages/backend`, or starts a local one for the run (about a minute) and stops it after. It refuses a `.env.local` that names a cloud deployment.
- Each run signs up a new account by email and reads the code from the Convex logs, so leave `EMAIL_PROVIDER` unset locally. Guests can't stand in: the backend treats them as signed out.
- It seeds `scripts/fixture-ledger.ts`, opens the link in headless Chrome under `vp dev`, runs the steps, and prints hydration time, page errors and the data requests each click fires. A page error fails the run. A data request breaks "a click never waits on the network": fix it or say why in the PR.
- The screenshot lands in `$TMPDIR/outlayr-verify/web-<feature>/`. Look at it, then attach it to the PR.
- `--phone` replays at 390 by 844 with touch, and saves under `web-<feature>-phone/`. Where the two layouts show different things, give each its own step with `on: "desktop"` or `on: "phone"` instead of dropping one.
- `--hold` keeps the signed-in tab up for 15 minutes after the steps and prints an `agent-browser --cdp` command for it. Use that tab for a state no feature reaches: an open menu, a dialog, the dark theme. Stay on that tab, since a new one loses the clock and the fixtures. End the hold with the `touch` it prints.
- Each worktree's local Convex gets ports of its own, so runs in two worktrees do not meet. For many replays in one worktree, keep `vp exec convex dev --typecheck disable --tail-logs disable` running in `packages/backend`: a run reuses it, and two can then go at once.
