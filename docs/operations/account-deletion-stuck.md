# Stuck account deletion

The phone drives each step of an account deletion with a secret only it holds, so a phone that is closed or wiped mid-deletion used to leave the job half done, with the account locked but not gone. Once a job is past `prepared`, the owner has confirmed and every step left runs on the server. The daily cron `finish abandoned deletion jobs` (`accountDeletion:finishAbandoned`) finishes, by job ID, any such job that is 24 hours past its TTL: purge, billing erasure, the final delete, then one more `accountDeletion:eraseLateWrites` pass for Stripe, RevenueCat and PostHog.

- A `prepared` job is never touched: its owner never confirmed.
- A job at `providersRevoked` after a Google receipt or a password check is handed back to its owner by `cleanupExpired`, as before, since nothing upstream was revoked. Only Apple ones, whose sign-in is already revoked, are finished.
- A phone that comes back later and a finisher run never both call Stripe, RevenueCat and PostHog: billing erasure takes a 15-minute claim on the job (`billingClaimedUntil`), and whoever finds it held waits.

## When it still does not finish

The run logs `[accountDeletion] abandoned deletion did not finish` and sends one `account_deletion_stuck` event from `outlayr-backend`, carrying only the job's `phase` and `provider`. The job's `stuckAlertedAt` keeps it from sending again; the cron keeps retrying it daily. Production keeps no Convex log history, so the event is the only signal. Set up a PostHog alert on it like **Guest retirement stuck** ([guest retirement](guest-retirement.md)); until then it shows up only in PostHog.

The phase says where it stops:

- `purged`: an upstream erase refused. Check the same keys as a stuck guest retirement, plus `STRIPE_SECRET_KEY`. The job stays at `purged` and keeps its claim free, so the next run retries.
- `providersRevoked`, `purging`, `billingErased` or `authDeleting`: a mutation failed. Find the job in the dashboard's `accountDeletionJobs` table by `stuckAlertedAt` and read the function's error in the Logs page while you run it again.

## Finish it now

Run the finisher for that job yourself, the same way as [finishing a guest retirement](guest-retirement.md#finish-it-now), with the job's `_id` and `userId`. It only deletes, so a duplicate run does no harm:

```sh
CONVEX_SELF_HOSTED_URL=https://api.tryoutlayr.com CONVEX_SELF_HOSTED_ADMIN_KEY="$(cat <key file>)" \
  <repo>/packages/backend/node_modules/.bin/convex run accountDeletion:finishJob '{"jobId": "<_id>", "userId": "<userId>"}'
```

The job reads `complete` with no `userId` when it has finished; `cleanupExpired` removes it the next day.
