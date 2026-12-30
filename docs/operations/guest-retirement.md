# Stuck guest retirement

`guests.retire` erases a guest's RevenueCat customer and PostHog person when the guest signs in (see [guest purchases](../internals/guest-purchases.md)). It backs off for 20 attempts, about three days. If an erase still fails after that, it keeps retrying once a day and sends one `guest_retirement_stuck` event from `outlayr-backend`. The PostHog alert **Guest retirement stuck** (hourly, on the insight [Stuck guest retirements](https://us.posthog.com/project/560285/insights/3jBS6sSO)) emails Daniel. The event is sent once and needs `POSTHOG_PROJECT_TOKEN`; if that send fails, the daily retry goes on silently. Production keeps no Convex log history, so this alert is the only signal.

The event carries only which erase is failing: `customer: false` is RevenueCat, `analytics: false` is PostHog, `data: false` is our own `guests.forget`, which hands the chats over and erases the rest. The guest ID stays on our servers, in the pending `guests:retire` job, because the privacy policy promises that a signed-in guest's analytics are deleted.

## Fix the cause

Three days of failures is not a blip.

- RevenueCat: check `REVENUECAT_SECRET_KEY` still works, and whether the customer still shows in the RevenueCat dashboard. A delete that never answers 404 means RevenueCat never processed it.
- PostHog: check `POSTHOG_PERSONAL_API_KEY` can still delete persons in project `POSTHOG_PROJECT_ID`. Personal keys can expire or lose scopes. During a regional migration, also check the three `POSTHOG_LEGACY_*` settings. Both projects must acknowledge erasure before the job can finish.

Once the cause is fixed, the next daily attempt finishes the job. Nothing else needs doing. An attempt that died halfway is started again by the daily "finish handing over guests" cron.

## Finish it now

The dashboard's Schedules page lists the pending `guests:retire` job with its `guestId` and `attempt`. To skip the wait, cancel that job, then run it yourself with the same arguments, so one retry chain remains and it does not alert again. A duplicate pass does no harm. Get the admin key from Daniel as a file and run it from a scratch directory whose `package.json` lists `convex`, because `packages/backend` picks up the local `.env.local`:

```sh
CONVEX_SELF_HOSTED_URL=https://api.tryoutlayr.com CONVEX_SELF_HOSTED_ADMIN_KEY="$(cat <key file>)" \
  <repo>/packages/backend/node_modules/.bin/convex run guests:retire '{"guestId": "<guestId>", "attempt": <attempt>}'
```

It prints `null` either way. Check the Schedules page afterwards: no new `guests:retire` job for that guest means it finished, and a new one a day out means an erase still fails.

## Deleting a guest by ID

`accountDeletion:startForGuest` deletes an anonymous account through the same job the app's own deletion runs: app data, Stripe, RevenueCat, PostHog, bank links, usage, sessions and the user. It refuses a registered account with `notGuest` and a guest linked to Apple with `providerLinked`, before writing anything. It returns `{"deleted": false}` for an ID that is already gone. A run that fails partway, such as on an upstream outage, keeps its place, and the same command answers `inProgress` for 24 hours, then resumes it. Run it the same way as above:

```sh
CONVEX_SELF_HOSTED_URL=https://api.tryoutlayr.com CONVEX_SELF_HOSTED_ADMIN_KEY="$(cat <key file>)" \
  <repo>/packages/backend/node_modules/.bin/convex run accountDeletion:startForGuest '{"userId": "<userId>"}'
```
