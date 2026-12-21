# Wear OS release

EAS builds only the phone app (`:app`). Build and upload the Wear bundle separately for the same Play listing.

1. From `apps/native`, set `APP_VERSION` and `BUILD_NUMBER` to the phone release values and run `vp exec expo prebuild -p android --clean --no-install`. Prebuild regenerates the Android project.
2. In `apps/native/android`, run `./gradlew :wear:bundleRelease`. Sign `../targets/wear/build/outputs/bundle/release/wear-release.aab` with the phone upload key using `jarsigner`. Verify it with `jarsigner -verify`.
3. Upload the signed bundle to the **Wear OS** form factor track in Play Console. Keep the same application ID and Play app signing key so the Data Layer can pair the apps.

Before the first upload, check sync on a real paired phone and watch, since emulators can't pair without a Google account. Log an expense on the watch with the phone in airplane mode. Force-stop Outlayr on the phone, turn airplane mode off, and confirm the entry shows up on the phone and drops out of the watch's pending list.

Play requires unique version codes across artifacts. Prebuild adds 100,000,000 to the phone version code for Wear. Use a new build number for each upload, including Wear-only releases.
