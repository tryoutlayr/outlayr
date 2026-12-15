# Stuck account deletion

The phone drives each step of an account deletion with a secret only it holds, so a phone that is closed or wiped mid-deletion used to leave the job half done, with the account locked but not gone. Once a job is past `prepared`, the owner has confirmed and every step left runs on the server. The hourly cron `finish abandoned deletion jobs` (`accountDeletion:finishAbandoned`) finishes, by job ID, up to 25 such jobs that are 24 hours past their TTL, the least recently tried first: purge, billing erasure, the final delete, then one more `accountDeletion:eraseLateWrites` pass for Stripe, RevenueCat and PostHog, scheduled in the same transaction as the delete. Each step checks again that the job is still abandoned.

- A `prepared` job is never touched: its owner never confirmed.
- A job at `providersRevoked` after a Google receipt or a password check is handed back to its owner by `cleanupExpired`, as before, since no data was erased yet; they may have to sign in again. Only Apple ones, whose sign-in is already revoked, are finished.
- A phone that comes back later and a finisher run never both call Stripe, RevenueCat and PostHog: billing erasure takes a claim (`billingClaimedUntil`) that covers every job of the account and outlasts any action, and whoever finds it held waits. The extra `eraseLateWrites` pass is not covered: like the passes main already schedules after an upstream write, it only sends deletes, which are safe to repeat.

## When it still does not finish

The run logs `[accountDeletion] abandoned deletion did not finish` and sends one `account_deletion_stuck` event from `outlayr-backend`, carrying only the job's `phase` and `provider`. `stuckAlertedAt` is set once PostHog accepts it, so a failed send is retried on the next run and a delivered one is not repeated; the cron keeps retrying the job itself. A run that dies at the action time limit leaves `finishStartedAt` behind; for 40 minutes no other run starts on that job, and the next one after that reports it. The event carries the phase the run reached, not the one it started from. Production keeps no Convex log history, so the event is the only signal. Set up a PostHog alert on it like **Guest retirement stuck** ([guest retirement](guest-retirement.md)); until then it shows up only in PostHog.

The phase says where it stops:

- `purged`: an upstream erase refused. Check the same keys as a stuck guest retirement, plus `STRIPE_SECRET_KEY`. The job stays at `purged` and keeps its claim free, so the next run retries.
- `providersRevoked`, `purging`, `billingErased` or `authDeleting`: a mutation failed. Find the job in the dashboard's `accountDeletionJobs` table by `stuckAlertedAt` and read the function's error in the Logs page while you run it again.

## Finish it now

Run the finisher for that job yourself, the same way as [finishing a guest retirement](guest-retirement.md#finish-it-now), with the job's `_id`. It only deletes, and it does nothing to a job that is not abandoned or that another run started on in the last 40 minutes:

```sh
CONVEX_SELF_HOSTED_URL=https://api.tryoutlayr.com CONVEX_SELF_HOSTED_ADMIN_KEY="$(cat <key file>)" \
  <repo>/packages/backend/node_modules/.bin/convex run accountDeletion:finishJob '{"jobId": "<_id>"}'
```

The job reads `complete` with no `userId` when it has finished; `cleanupExpired` removes it the next day.
