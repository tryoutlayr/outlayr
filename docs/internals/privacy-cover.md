# The app lock's privacy cover

`apps/native/modules/privacy-cover` covers the app with native code while the app lock is on. A cover drawn by
JavaScript comes late when JavaScript is late or frozen, and sheets and alerts have windows of their own above it.

- **A leave has a number.** Native code counts the times the app goes away. JavaScript opens the page for one number, so
  an unlock that arrives after the next leave opens nothing. Face ID, Control Center and the trips in
  `lib/app-handoff.ts` are not leaves.
- **The lock is drawn inside the cover's window.** There is no moment when one is gone and the other is not there yet.
- **If JavaScript never answers, the cover stays.** Showing the ledger is not an option while the lock is on. The way
  out is to close the app and open it again.
- **Nothing is stored on the phone.** A cold start has no page to cover: the lock is in the same commit as the first
  page. The cover is armed only while the gate is mounted, so an error screen is always in reach.
- **Android's recent apps show Outlayr live**, before it is paused. Only the activity hears that it lost the front
  (`onTopResumedActivityChanged`), so `plugins/with-android-privacy-cover.ts` tells the cover. Later the card is a
  picture, and that one is empty from Android 13 on (`setRecentsScreenshotEnabled`). Before that, only the cover's
  window is secure: a secure app window would also block a person's screenshots of their own ledger.
- **iOS draws the keyboard above every window**, whatever its level, but only for the key window. So the cover becomes
  the key window.
- **The page shows through as a few soft colors**, never as the system's own blur: behind that, the length of an amount
  and the height of a bar still show. `PageBlur` draws the page at 8 points per pixel and blurs it so far that a full
  bar chart and an empty one look alike. Before making it weaker, compare two pages with very different amounts.
- **The cover never waits for a picture.** Android needs some frames to copy the page, so there the cover starts solid.
  It stays solid when it cannot copy everything on screen: before Android 10, and with a sheet open before Android 14.
  A cold start and Reduce Transparency are solid too.
- **Ori's files are shared.** Android reads them from `ios/Ori`. Her moves start and end on the still, or she would jump.
