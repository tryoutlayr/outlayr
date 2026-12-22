# The iPhone tab bar

On an iPhone with Liquid Glass the app draws its own tab bar (`src/navigation/glass-tab-bar.tsx`) over a hidden
`NativeTabs`. Older iOS, iPad and the unfolded iPhone Duo keep the system bar, and Android has its own layout.

## Why not the system bar

Tried side by side on the Log on 2026-12-22 (iOS 27.0, expo-router 58.0.34, react-native-screens 4.30.1).

| Wanted | `NativeTabs` |
|---|---|
| Collapse to the open tab's circle on scroll | Works (`minimizeBehavior="onScrollDown"`) |
| Reopen on an upward scroll mid-list | No, only back at the top or on a tap |
| The add button above the bar, dropping into line as it collapses | No, `prominent` always sits beside a shorter bar |
| The add button's menu | No, a tab item only reports a tap |
| Moving our own button with the collapse | No, no event reports it |

## What hiding the system bar costs

- UIKit stops reserving room for it. Every scroll view inside a tab needs `contentInset={useBarInset()}`, or
  `<TabListClearance />` last in a SwiftUI list. A new screen in a tab without it ends under the bar.
- Pressing the open tab no longer pops its stack or scrolls to the top, so the bar does both. A tab's own screen
  spreads `useTabScroll`. The SwiftUI Accounts list collapses the bar but does not scroll to the top.
- With VoiceOver on the bar never collapses.

## The add button

- It always adds. What it adds is the open screen's choice, through `useAddMenu` (`src/navigation/add-menu.ts`). A
  screen in a tab that never calls it has no button, so a pushed detail or Settings starts without one.
- One button serves every tab, so it holds still through a tab switch and only its menu changes.
- The open screen is read from the tabs' navigation state. Focus would be wrong: the sheet a menu row opens takes it,
  and the button would leave while its own sheet rises.
- With a single row, a pressable over the menu runs it. Swapping the SwiftUI menu for a button redraws the glass.
- Where the system bar stays, the Log keeps its floating button and Balances its header +.

## Glass traps

- Clear glass over other glass brightens what is behind it: in light mode it turns white. The lens uses the dark
  variant plus a faint shade that cancels the rest.
- It also blurs its center, so the filled icons are drawn again above it, inside the rim.
- Glass that reaches zero opacity never draws again. At rest the lens is parked below the screen instead.
- `overflow: "hidden"` on the bar cuts off the glass rim. Only the outlined icons are clipped.
