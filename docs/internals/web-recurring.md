# Web recurring

The Recurring page reads schedules straight off the ledger: every transaction with a recurring type is a
chain, and its back-filled occurrences are its history. The model is `apps/app/src/lib/recurring.ts`; the
rows it writes come from `apps/app/src/lib/recurring-writes.ts`. The rules both share with the MCP tools
(`packages/backend/confect/mcpSchedules.impl.ts`) are in `packages/money/src/schedule.ts`, and the pause book
is in `packages/backend/confect/lib/recurringBook.ts`.

## What is stored where

- **Schedules are transactions.** Create, edit, log, skip, stop and restart write the same rows native
  writes, so both apps agree on every chain.
- **Pauses and dismissed suggestions are one synced `appMeta` row**, key `recurring`, holding JSON. Native
  does not read it: the pull keeps only the keys in the [app meta registry](./app-meta.md).
- **Native has no pause.** Pausing really stops the chain, and a dated pause writes its resuming charge at
  once. A phone shows the chain as ended until that charge, and resuming on the web restarts it.
- **A pause that MCP stops stays in that row** with a `resumes` day long past and no `toId`. The web passes over
  it, and MCP lists it as finished.
- **The last writer wins the whole row**, as with [web rules](./web-rules.md).

## Known edges

- Skip drops every charge still due, not only the oldest: the chain can only move past a date by logging it. With more than one due, the button says how many it skips.
- Logging a due charge drops the due charges older than it.
- A pending carrier with a card fee loses the fee when it is paused and resumed.
- Detection groups entries by merchant, kind and currency, and skips a merchant that already has a chain.
  A dismissed suggestion stays dismissed for that group, whatever its amount or cadence does later.

## MCP writes and late phones

A phone posts what is due when it launches, before it syncs, so it can post from a schedule an assistant has
already changed. Once a schedule's last entry is logged, an MCP edit or pause also:

- **Writes the next charge under the id the phone would derive for that day, in a new era** (`restoredAt`), so
  the phone's own copy loses however late it arrives.
- **Deletes the old chain's next three charges, and any others within 35 days, before they exist.** A phone that posts
  one loses to that tombstone. They are blank like erased rows, so Recently Deleted does not list them.
- **Gives the paused seed an id of its own.** Charges from a resume, here or on the web, then never land on one
  of those tombstones.

Correcting a charge already posted (`correct_posted_charge`) moves the schedule to the next charge first, because
its day and amount are the ones the row holds. The corrected row also gets a new era: a late phone retires its own
copy of it with a later `updatedAt`, which would bring the old amount and day back. A finished schedule has no next
charge, so the `recurring` row keeps it, as with a stopped pause, and only MCP lists it from then on.

Two gaps stay open, as they do for web edits. Stopping writes no tombstones, because undoing the stop on a phone
reuses the same ids. A charge that is still ahead is edited in place, so a phone that stays closed past the
charge after it can still win with its old copy.
