# Paywall analytics

Google Play runs every release through its pre-launch report on Firebase Test Lab devices. They open the onboarding paywall, can't buy, and usually fail to load plans. Left in, they read as real Android users whose store is broken.

From the build that ships the `TestLab` module (`apps/native/modules/test-lab`), every event from those devices carries `test_lab: true`.

Events from before that build have no flag. To filter them, exclude Android events whose GeoIP falls on MaxMind's default US point with no city: `$geoip_latitude = 37.751`, `$geoip_longitude = -97.822`, `$geoip_city_name` is not set. In the 90 days to December 13, 2026 that matched 221 people, with 69 paywall views and no purchase starts. It can also drop a few real US users whose city MaxMind doesn't know, so use it for paywall funnels, not for user counts. The project's test-account filters already apply it, along with `test_lab` is not set, which every Play test device will carry once the native build tags it.

When plans fail to load, `paywall_dismissed` carries `plans_error_tag` (the app's error), `plans_error_code` and `plans_error_name` (RevenueCat's), and on Android `plans_store_code`, Play's billing response such as `BILLING_UNAVAILABLE`.
