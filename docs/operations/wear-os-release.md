# Wear OS release

The Android run of `eas-build.yml` builds the phone and watch bundles together, signed with the same upload key. The watch bundle is in the run's `wear-archive` artifact. Upload it to the Wear OS production track after the phone bundle, from `apps/native`:

```sh
gh run download <run id> -n wear-archive -D build-wear
node ../../.agents/skills/release/play.ts upload build-wear/<name>.aab wear notes
```

Keep the same application ID and Play app signing key so the Data Layer can pair the apps. The track exists only while Wear OS is an added form factor in Play Console, under Test and release > Advanced settings.

When the sync code changes, check it on a real paired phone and watch, since emulators can't pair without a Google account. Log an expense on the watch with the phone in airplane mode. Force-stop Outlayr on the phone, turn airplane mode off, and confirm the entry shows up on the phone and drops out of the watch's pending list.

Play requires unique version codes across artifacts. Prebuild adds 100,000,000 to the phone version code for Wear. Use a new build number for each upload, including Wear-only releases.

Every Play description must name the watch complication, in each language and in the custom listings, or Google rejects the Wear release. The custom listings are edited only in Play Console. After a rejection `play.ts` fails at the commit, since the API won't send changes for review by itself. Run a scratch copy whose commit URL ends in `?changesNotSentForReview=true`, then submit from Publishing overview.

Google also rejects the watch bundle on its [Wear app quality checklist](https://developer.android.com/docs/quality-guidelines/wear-app-quality). Before uploading a watch change, open every screen on a 192dp and a 227dp round watch, at the default and the largest font size, and scroll it: the scrollbar shows, no text overlaps or is cut off, essential text is at least 12sp and the rest 10sp, buttons are at least 48dp (the keypad keys cannot be, twelve of them do not fit a 192dp circle), and on Wear OS 5 or later swiping right goes back one screen (Wear OS 4 and older close the app instead). A rejected bundle must also be replaced on the internal testing track (Wear OS), and the watch screenshots must match the new version.

Do not add Compose's `SwipeToDismissBox` for back navigation: next to the system's own swipe it misses swipes on Wear OS 3 to 5.
