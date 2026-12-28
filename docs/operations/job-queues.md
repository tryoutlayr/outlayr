# Job queues

Five `@convex-dev/workpool` components run the backend's background work: `enrichmentPool` (merchant lookups), `emailPool` (account mail), `bankSyncPool` (the bank list), `bankEmailPool` (bank emails users forward to their Outlayr address) and `bankEmailAddressPool` (the Cloudflare rule behind each of those addresses).

## Deploying workpool 0.5 for the first time

0.5 rewrites the queue tables as it runs, so queued work carries over, but there is no way back to 0.4. It needs a Convex engine that knows `v.commitTs()`; the `CONVEX_VERSION` pinned in `deploy/self-hosting/docker-compose.yml` (November 21) does.

Before the deploy, while 0.4.16 is still live, record where each queued job waits. Jobs queued before 0.4.15 don't have it:

```sh
for pool in enrichmentPool emailPool bankSyncPool; do
  convex run --component $pool migrations:backfillPendingStartIds
done
```

The command returns before the work is done. Wait until the logs show `Done backfilling` once per pool, then deploy the backend.

The upgrade notes also offer `recovery:recoverLegacyCompletions`. Skip it: it only frees slots held by mutations, and every job here is an action.

## Work that never settled

When a job ran but the pool could not record its result, even after trying again, it frees the slot and moves the job to a dead-letter list. Its `onComplete` does not run until someone decides:

```sh
convex run --component emailPool deadLetter:list
convex run --component emailPool deadLetter:retry '{"id": "<id>"}'
convex run --component emailPool deadLetter:discard '{"id": "<id>"}'
```

`retry` records the stored result and runs `onComplete`; it repeats the job only if that result was a failure with attempts left. With `resultAvailable: false` only `discard` works, and `discard` skips `onComplete`, so check the row it leaves behind first:

- `emailPool`: the `outboundEmails` row stays, except a code, which `emailOutbox.expire` deletes.
- `enrichmentPool`: a lookup that succeeded already wrote its outcome. One that failed stays queued in `enrichmentJobs`, out of the results, until the app asks for the same entry again.
- `bankSyncPool`: nothing. The nightly sync runs again.
- `bankEmailPool`: the raw email stays until `bankEmail.expire` deletes it, 23 hours after it arrived, and marks the message `failed`. If it was filed, the entry is there but its message does not link to it. The user's next emails wait up to an hour, then go on without it.
- `bankEmailAddressPool`: a removal keeps its `bankEmailRemovals` row and starts again every hour until the rule is gone. A new address shows as `late` until the user tries again.
