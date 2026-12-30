# Convex sync for user data

## 1. Auth

Sync mutations use the validated `authComponent.getAuthUser(ctx)` and derive `userId` from it, never from a client argument. Every sync query and mutation starts by resolving it and rejects with `ConvexError("Not authenticated")` when it is null.

Sign-in is optional. The app is local-first and must keep working signed out, so it lives behind a Settings row and never as a wall in front of the Log.

### What happens to an existing local ledger at first sign-in

Four cases, decided by inspecting the local store at sign-in:

1. **Local ledger is untouched, server is not** — no rows in any synced table but the starting
   categories, unedited, and the settings. → **Replace.** Wipe the replicated local tables and pull the
   account's ledger from seq 0. This is the normal second-device case.
2. **Server is empty** — the first-ever sign-in. → **Adopt.** Push everything local,
   unmodified, as the account's initial ledger. No prompt. An untouched ledger is pushed too:
   it holds the starting categories and the currency picked before signing in (§5). A server
   with only settings is empty, since a first sync and the web both save the time zone alone.
   The exception is an untouched profile made on another phone, whose currency is a guess.
3. **Both non-empty** — reinstall onto a used account, or a device that was used offline
   signing into an account that already has data. → **Ask, once.** "Keep this iPhone's
   ledger / Keep the account's ledger / Keep both". Silently merging double-counts money;
   silently wiping destroys it.
4. **The ledger names another account** (`isAnothers`) and holds entries, or anything that
   account has not sent. → **Ask**, even when this account is empty: add them to this account,
   start empty, or sign out. The other account's unsent changes exist only here, so its marker,
   queue and pause change in the same transaction as the answer, never before one. Signing out
   from the question leaves all three as they were. An empty queue does not skip the question:
   it is no proof that everything arrived.

The account a ledger already adopted is not asked again. Signing out only pauses sync
(`syncPausedBySignOut`), and that account's return turns it back on with whatever waited,
including what was written meanwhile. A switch turned off by hand stays off, and so does a
ledger another account opened in between, since what they wrote is not the first one's.

A phone can have sync off without anyone having chosen it, and nothing there tells that apart from a
switch turned off by hand. So the Log asks once per account and phone (`syncOffNotice`), and
turning sync off records the answer in the same transaction, which is why nobody who chose is asked.
An account still waiting for the EEA or UK opt-in never had sync on: its own sheet asks instead.

A ledger whose account was deleted is nobody's, like a guest's. `deletedAccounts` in Personal
notes the ID once the deletion completes, for every profile on the phone, and stays on it.
Clearing the marker instead would have to happen before the deletion, which can still fail, and
the check would then ask in the middle of it.

"Start empty" drops rows without tombstones and does not stamp `wipedAt`, which would empty the
other account's profiles too. Their files stay for that account, off this one's list.

The answer has to rest on what the phone held before the account's rows arrived:

- One check or choice runs per ledger at a time (`inAdoptionTurn`). A replace writes in one transaction, but the app
  reads on the same SQLite connection, so a second check would see those rows before their marker. A remount or a
  returning connection is enough to start one.
- The rows and the marker commit together, and so do the sync gate, the queue and the marker of an adopt. A launch after
  a kill finds the ledger either untouched or adopted.
- A replace nobody chose checks again, inside its transaction, that the phone is still untouched. If an entry was logged
  during the download, it asks.
- A choice decides everything again before it acts, so one tapped late changes nothing on a ledger already settled.

"Keep both" is a straight union — every row from both sides survives, and the duplicate
categories are the user's to clean up. Do not attempt automatic de-duplication by name.

## 2. Schema

The list of record is `SYNCED_TABLES` in `packages/backend/confect/lib/syncTables.ts`. `syncState` is a control table and `exchangeRates` stays server-owned and unreplicated.

One backend-only table sits outside the stream: `convertedPayments` (`userId`, `localId`,
`transferId`) records each ledger row a confirmed card payment tombstoned and the transfer it
became. It holds ids and no bank data, so disconnecting a bank leaves it and only account
deletion removes it. `push` reads it to refuse every payload for a converted original,
re-emitting the stored tombstone with a fresh `seq` so a stale backup's device pulls it again.
A transfer's fee also carries a `transferId` but has no row here, so a backup restore still
lifts it.

Nothing but `by_user_and_seq` (the pull cursor) and `by_user_and_localId` (the push upsert lookup) is indexed for sync, because every read the app performs runs against the local SQLite replica. The one exception is a server feature that must find a row by a local reference (card payments read splits, tags, attachments, photos and installment plans by `transactionId`, and child fees by `feeForId`); those indexes serve that feature only.

### Where the local schema's assumptions translate, and where they don't

| Local assumption | Translates? | Note |
|---|---|---|
| "integer cents" | no, the premise is wrong | `amount` is `real()`: float dollars, not integer cents. SQLite `REAL` and JS `number` are both IEEE-754 float64, so it round-trips bit-for-bit; sync neither introduces nor repairs the rounding that already exists locally. Do not "fix" it inside the sync layer. |
| Recurrence materialization (`recurrence-backfill.ts`) | yes | It is a *local* computation. Child ids must be deterministic so two devices sweeping the same parent write the same row instead of duplicate charges. |
| `amountUsd` / `exchangeRate` / `exchangeRateType` | yes, verbatim | Frozen at write. Never recompute them server-side; `keptCanonical` (`transactions-core.ts`) documents why re-freezing is unsafe. |
| `budgets.categoryId`, one live budget per category (`budgets_categoryId_unique`, partial on `deletedAt IS NULL`) | no Convex equivalent | Convex has no unique constraint and the schema deliberately does not fake one. Reconciled client-side, see §4. The index is partial because a pulled tombstone that still carried its `categoryId` once collided with the live budget and wedged every later pull. |
| `mainBudget` singleton | same | Convention, not a constraint. |
| `transactionTags`, one live link per `(transactionId, tagId)` (`transactionTags_pair_idx`, partial on `deletedAt IS NULL`) | same | Two devices tagging the same entry offline each mint their own link id. Reconciled client-side at the write, see §4. The index is partial because a tombstoned link once held the slot and the second link wedged every later pull. |
| `imageUri` | never, device-local | A `file://` path whose container uuid changes on every app update. Replicating it lost photos: the receiver could not resolve the path, its launch reconciliation nulled the column, and the resulting push tie-broke on `deviceId` back onto the *originating* device. |
| `imageKey` | yes, verbatim | The photo's object key. Not a url: a signed url expires, so every read re-mints from the key. The bytes travel out of band, never in a `push` batch. |
| `transactions.occurrencePeriod` | optional, nullable | Weekly (including biweekly), monthly and yearly charges carry a schedule fingerprint, start instant, step and root id. SQLite indexes that suffix uniquely, including deletions. The prefix records the generated instant, write stamp and anchor so a moved carrier starts a new sequence. Older clients can omit the field. |
| `unreviewed` | optional, absent reads as `false` | The "to review" flag behind the web sidebar badge. Builds older than the field never send it, and push patches, so their edits keep the server's value. Reviewing bumps `updatedAt`, or the cleared flag would lose last-writer-wins to the stored `true`. |

| `appMeta` key/value | partly | Each key has an `updatedAt` but no `deletedAt`. Only the meta keys whose sync scope is `synced` in the registry (`app-meta-registry.ts`) sync: the currency and how the ledger reads, which belong to the person. `colorScheme` stays local because an OLED phone at night and a tablet in daylight want different answers; `numberEntryType` because a phone typed one-handed and a tablet typed with both do (syncing it let a second device reverse a choice). `biometricLock` and `notification*` describe a permission this handset holds; `sync*` and `ledgerAdoption` are this device's replication identity; `firstLaunch`, `onboardingComplete` and `recurrenceRepaired` record this install's first run. `timeZone` is the one synced key a device writes on its own: the MCP tools need it to date entries. Each device writes it only when its own zone changes, tracked in the device-local `timeZoneMirrored`, so a zone pulled from another device is never written back and two devices in different zones don't trade it on every foreground. |
| `exchangeRates` local replica | never | One-way server to device, wiped and replaced. Not user data. |

## 3. Sync protocol

Local-first, offline-usable, never blocking a write. SQLite stays the source of truth for every read; Convex is a replication target.

### The watermark

One counter per user, `syncState.nextSeq`. The push mutation stamps each row it writes
with `seq = nextSeq + i` and then patches `nextSeq += n` — **one counter write per batch,
not per row**. A three-device household is nowhere near the write contention that makes a
single hot document a problem in Convex.

Rejected alternative: ordering by `updatedAt`. That is a *client* wall clock and cannot
totally order two devices; a phone whose clock jumps backwards would silently lose
writes. Rejected alternative: `_creationTime` — it does not move on patch.

Because one counter spans every replicated table, the pull can merge-sort the streams into one causally-ordered log.

### Push

1. **Outbox.** A local `outbox` table is populated by `AFTER INSERT` / `AFTER UPDATE` SQLite triggers on the replicated user tables, plus an `AFTER DELETE` trigger that drops the row's entry.

   No migration declares these triggers. `ensureOutboxTriggers` builds them from `SYNCED_SPECS` after `migrate` and before the first-launch seed, so a table added there replicates with no trigger migration and a table drizzle-kit rebuilt gets its triggers back. The migrations up to `0044` that declared triggers by hand stay as shipped.

   **A migration queues what it writes.** The triggers are built after the whole pending
   batch commits (`migrate` runs every pending migration in one transaction), so a new table
   has no trigger during its own migration, a rebuilt table has none for the rest of the
   batch, and an install that skipped a build runs two releases' migrations as one batch.
   Never count on a trigger inside a migration: one that inserts, updates or tombstones a
   replicated row enqueues those rows itself, gated as the triggers are and skipping rows
   already queued so a pending edit keeps its `seq`:

   ```sql
   INSERT INTO `outbox` (`tableName`, `localId`, `enqueuedAt`)
   SELECT 'tags', `id`, CAST(ROUND((julianday('now') - 2440587.5) * 86400000) AS INTEGER)
   FROM `tags`
   WHERE ((SELECT `value` FROM `appMeta` WHERE `key` = 'syncEnabled') = '1'
       OR (SELECT `value` FROM `appMeta` WHERE `key` = 'ledgerAdoption') = (SELECT `value` FROM `appMeta` WHERE `key` = 'syncAccountSubject'))
     AND NOT EXISTS (SELECT 1 FROM `outbox` WHERE `tableName` = 'tags' AND `localId` = `tags`.`id`);
   ```

   Where a trigger does exist it has already queued the row and the `NOT EXISTS` skips it.
   The same holds for a meta key whose sync scope becomes `synced`: the rebuilt trigger sees later
   writes only, so a value already stored is pushed on its next change unless a migration
   queues it.

   **Sync off stops sending, not queueing.** Once an account is confirmed for a ledger, the
   triggers queue whether sync is on or not, so the queue is always exactly what that account
   has not sent. A joined ledger depends on it: it is a copy of its owner's, so it can't be
   queued whole when its member comes back, and an empty queue is what lets it be deleted.
   Comparing `updatedAt` with the last sync instead would miss edits made after the phone's
   clock moved back. Only deleting the account empties the queue (`endSync`). Builds before
   this one emptied it when sync went off; `queueDroppedChanges` finds what a joined ledger
   lost that way, once, by comparing it with the server's log. Until that has run, an empty
   queue proves nothing and the ledger is not deleted while another account is signed in.

   Triggers, not repo calls, because writes already happen outside the repos:
   `recurrence-backfill.ts`, `canonicalize-backfill.ts`, and the App Intents drain in `system-sync.ts`. A repo-level outbox would have to
   touch every one of them and would silently miss the next one.

2. **Drain.** Idempotent: a row re-pushed with an unchanged `updatedAt` is a no-op at the server; a row that loses is skipped (R2 in §4 says how its device still converges). The batch size is chosen against Convex's per-transaction limits, and the binding one is the 4 096 index ranges a mutation may read: it does one `by_user_and_localId` lookup per row.

3. **Durability.** Do **not** rely on `ConvexReactClient`'s in-flight mutation queue: it is in-memory and does not survive an app restart. The outbox table is the durable queue. This is the whole reason it exists.

### Pull

The applier writes a page in **one local transaction**, then deletes the outbox rows its own writes created (the triggers fire on them, and leaving them would echo the page back as a push), then writes the new cursor. Crash-safe: the cursor only advances after the rows land.

The applier must also run the batch with `PRAGMA foreign_keys = OFF` and restore it after. Apply order within a page does **not** guarantee that a category precedes a transaction referencing it: `seq` is *last-modified* order, so a category edited today has a higher `seq` than a transaction created against it last year. This is cheap: FK enforcement is already opportunistic (`src/db/client.ts`) and the declared cascades are already done by hand (`src/data/deletion-plan.ts`).

### 3.5 Photos — a second channel, not another row in the stream

A JPEG cannot ride the `push`/`pullSince` stream: it would blow the mutation size limit
and stall every other table behind it. So a photo is split.

- **The pointer** is the `imageKey` column on the row that owns the photo (`transactions`,
  `accounts`, `transactionAttachments`), an ordinary replicated column that converges by the
  same last-write-wins rule as everything else. `transactionPhotos` holds a copy migration 0011
  backfilled once; nothing reads or writes it yet, so the device's photo pass skips it
  (`dormantPhotos` in `src/data/sync-tables.ts`) while the server still counts its keys. It is a **key, not a url** —
  the bucket adapter re-signs on every call, so a stored url is a reference that rots. Reads re-mint.
- **The bytes** move device ↔ storage directly over signed POST/PUT/GET urls. Only the three small
  calls that mint and account for those urls go through Convex
  (`packages/backend/confect/photos.ts`); the payload never does.

The key is `transaction-photos/<userId>/<device file name>`. The user id half is written by
the server and never accepted as an argument, so ownership is enforced by re-deriving the
prefix from the session. The name half makes the key **derivable rather than allocated**,
which is the only safe retry when the store has no transaction to roll back: an upload that
dies mid-PUT retries onto the same key and overwrites instead of orphaning bytes.

Ordering is chosen for which half is survivable when the two systems disagree — and they
will, because they cannot be made transactional with each other:

| Situation | Outcome |
| --- | --- |
| Row arrives before its bytes | `imageKey` set, `imageUri` null. The identity tile's existing fallback renders. The next photo pass fetches. |
| Upload interrupted | Nothing recorded, bytes possibly half-written. The retry re-derives the same key. |
| Delete races a device mid-download | The GET 404s, the key **stays** on the row, and the next pass retries. Clearing it would make a transient miss permanent loss. |
| Tombstoned row | The object is **kept**. The undo window restores from a tombstone and a device that has not pulled the delete is still rendering it. |
| Release crashes after the metadata row goes | An object leaks. Deliberate: a leak costs storage, the reverse order costs a photo. |


Photo storage is free and ungated, matching replication. `checkPhotoQuota` refuses before an upload url is minted, summing one `photoSizes` row per object because a bucket takes no prefix. Refusing at url-mint time is the only refusal a client cannot route around. `docs/internals/storage.md` collects the storage traps.

### 3.6 Profiles: one ledger per profile

Personal is the ledger every install has. A Pro user can add profiles (Work, Family), and each
is a whole ledger of its own: its own SQLite file (`outlayr-<profileId>.db`) and its own owner on the server.

- **Server owner.** Sync functions take an optional `profileId` and store
  rows under `${userId}:${profileId}` (`syncOwner`). The user half comes
  from the session and the profile half must be a UUID, so a profile id only namespaces rows the
  caller already owns, and every existing `userId` index scopes a profile with no new index.
  Account deletion walks the `userId:` key range for rows and counters.
- **Sharing.** A member joins through a `profileInvites` code, and `resolveLedger`
  (`confect/lib/profileLedger.ts`) hands them the owner's key off their `profileMembers` row, so
  the owner's rows never move. With no membership row the profile is the caller's own, because
  its registry row can reach the server after its ledger does. A member who leaves keeps the row
  with `leftAt` set, so their device is refused (`NOT_PROFILE_MEMBER`) instead of syncing into an
  empty ledger under the same id; deleting the owner's account leaves the rows as anonymous
  markers for the same reason. Devices pick profile ids, so the first account to share an id
  keeps it. Pro and account deletion follow the owner. Another person's photo is readable only
  where a shared ledger names it and its uploader belongs to that profile (`sharedPhotoKeys`).
  Keys are client-written, so a push drops another person's key unless that ledger already names
  it (`withoutForeignPhoto` in `confect/sync.impl.ts`); membership covers keys stored before that,
  such as a restored archive's.
  On the device a joined ledger is a replica of the account that joined it, so sign-in never offers
  or adopts it. While its file syncs as another account it opens for nobody else: sign-in lands on
  Personal, the sync and photo passes stay paused, and an invite, a switch or a move into it is
  refused. The file waits, unsent entries included, until that account returns. One with nothing
  unsent is deleted when the signed-in account isn't a member. An answer that arrives after another
  account signed in counts as signed out, so the outbox stays. A push also names the account it is from
  (`accountId`), since Convex can send it again after another sign-in, and the server answers null to
  any other session. The argument only refuses: the write always goes to the authenticated account.
- **Erasing a shared profile is its owner's call.** `pushFor` skips a member's erase and hands
  the stored rows back (`shareVerdict`). An erase stamps every row it changes with one instant and
  gives its entries the zero date, so the instant kept in `profileMembers.refusedErase` ties the
  undated rows to it. The stored rows stay as they were: only that member's pulls carry the later
  `restoredAt` that beats their tombstones (`servedToMember`), and `storedFromMember` takes it off
  that member's edits, for the last 50 erases. Stored, it would beat the owner's unsent edits, and every
  later phone edit of a budget, split, photo, attachment or account, which have no local
  `restoredAt`.
- **A member deletes only the entries they added; the owner deletes any.** `pushFor` skips the rest and
  hands the stored rows back to that member alone (`memberDeletes` in `confect/lib/memberDelete.ts`): the
  row keeps the eras it has to beat in `handedBack`, and `servedToMember` puts one on that member's pulls.
  It is never an error, since a batch that fails stays queued and stops that phone's sync.
  - An entry goes with its parts. A fee, a loan share and an installment follow the entry they came from,
    whoever wrote the row, and taking one off an entry that stays is an edit, open to everyone. A payment
    on a purchase is its own entry, so one that someone else made on a deleted purchase stays as a plain transfer.
  - A series belongs to whoever logged its first charge (`authorOf`). Later charges are written by the
    first phone to open that day, so their own stamp says nothing.
  - An account or a category that would take someone else's entry stays whole, and so does everything
    deleted at that instant. It reads the ledger after the moves sent before it, so moving the entries
    first works.
  - The apps check the same rule before they offer a delete (`@outlayr/money/added-by`; `takesOthers` on the
    phone, `ownershipIn` on the web). Change it there and in `memberDelete.ts` together. On the web,
    pausing or resuming a subscription also takes its next charge, so it follows the same rule there.
  - Known gaps: a charge whose `occurrencePeriod` is null (a daily one, or one an edit cleared) starts a
    new series, and the web falls back to a charge's own stamp when the first is outside the window it
    loaded. A member who edits an entry and deletes it before syncing loses the edit too. A
    member's unsent edit of an entry from before sharing, which has no stamp, makes it look like their own until it
    is sent, so the app offers the delete and the server hands the entry back. A change of over 500 rows, or one
    behind that many, is cut across pushes, and the server judges each push alone: of a category or account delete
    refused in a later push, the member's own entries and the budgets sent earlier stay deleted, and an unlinked
    loan payment or a schedule moved on can end up with both its rows. `bringBack` looks at 1,000 parts per table.
- **A profile opens before its account is confirmed only where it was made.** It is born naming the
  account that made it (`syncAccountSubject`, with sync off), so on that phone it opens without a
  connection for that account. Opening confirms nothing: rows go up once the server has answered
  for the account. Until then what it holds exists nowhere else, so for anyone else who signs in it
  waits, as a joined one does. That first sync always merges, never replaces or asks, since the
  person may be writing in it by then and both sides are the same profile. Any other ledger without
  an answer waits under `AuthCover`: one from another phone may only look empty, and one that names
  nobody could be anyone's.
- **The registry** is the synced `profiles` table, and only Personal's file holds rows. Another
  profile reads it over a second connection (`src/data/profile-registry.ts`); edits made there
  queue in Personal's outbox and push on the next launch into Personal.
- **Switching** writes the active id to a file the database open reads synchronously, then
  reloads the app: every atom, live query and sync loop holds the old ledger. A new profile's
  ledger is seeded before its registry row exists, carrying the person's preferences and
  finished onboarding but none of Personal's sync bookkeeping (`CARRIED_META_KEYS`).
- **Photos** share one device directory across ledgers, and the orphan sweep reads only the
  active ledger, so it purges nothing once a device has a second profile.
- **Not scoped yet:** server features that read the ledger (MCP, recap) still read Personal
  only, and an enrichment answer that lands while another profile is open is acked unapplied. A
  deleted profile's server rows stay until the account is deleted.

## 4. Conflict resolution

Three rules, in order.

```mermaid
stateDiagram-v2
    direction LR
    [*] --> Live: insert (restoredAt null, era 0)
    Live --> Live: edit (R2, updatedAt)
    Live --> Tombstone: delete, or R3 release (era = deletedAt)
    Tombstone --> Restored: restore (restoredAt = restoreStamp, past the tombstone's era)
    Restored --> Restored: edit (R2, era stays restoredAt)
    Restored --> Tombstone: delete (keeps restoredAt, era = max(deletedAt, restoredAt))
```

Two versions of one row merge on the same order everywhere: the later era wins (R1); at
the same era a tombstone beats a live row; then the greater `updatedAt` (R2); then a
tie-break, the one step each side states for itself (R2 below). `compareVersions` in
`packages/backend/confect/lib/syncOrder.ts` is everything before the tie-break, and both
`incomingWins` (backend) and `incomingWinsLocally` (native) are built on it.
`apps/native/src/data/sync-convergence.property.test.ts` runs three devices, the web
client and the server through random edits, deletes, restores, pushes and pulls on skewed
clocks, and checks that every replica ends on the server's row, that no unsent edit is
dropped for a row the server would not keep, and that a restore ends past the tombstone
it lifted.

### R1 — A tombstone wins unless the row was restored after it

Every replicated row carries `restoredAt` in its envelope: when it was last lifted from a
tombstone, or null. A version's **era** is `restoredAt` for a live row and
`max(deletedAt, restoredAt)` for a tombstone (null reads as 0). Compare eras first and
the later one wins outright; at the same era a tombstone beats a live row; only then
does R2 run.

- Device A deletes at t=10; device B, offline, edits at t=12. B's row has era 0 against
  the tombstone's 10, so the row stays deleted. `updatedAt` never enters into it.
- A restore from Recently Deleted stamps `restoredAt` past the era of the tombstone it
  lifts (`restoreStamp`: now, or the tombstone's era + 1 when this clock is behind), so a
  restore always beats the delete it undoes, on the server and on every device.
- A delete made after a restore wins: its tombstone keeps the row's `restoredAt`, so its
  era is never earlier than that restore, whatever the deleting device's clock says.
- A delete that never saw the restore (made offline on a live copy) is judged by wall
  clock: it wins only if its `deletedAt` is later than the `restoredAt`. A tie goes to
  the tombstone.
- An edit that raced the original delete loses to the restore too (era 0 against the
  restore's), so the restored entry is the one that was deleted, not an edit the
  delete had already beaten.

The era is a total order, which is why tombstones compare on it as well: two tombstones
of the same row are ordered by `max(deletedAt, restoredAt)` before `updatedAt`. That
differs from comparing `updatedAt` alone only for two different deletes of one row, and
it is what keeps the outcome independent of push order.

*Defence.* A deleted expense reappearing on a phone weeks later reads as a
data-integrity bug and silently changes every total that row is in, so nothing but an
explicit restore may beat a tombstone. Before Recently Deleted shipped the rule was
simply "a tombstone is absorbing"; once the app could restore, that rule left a restored
entry live on the one device that restored it and deleted everywhere else.

**What writes `restoredAt`.** `transactionsRepo.restore`: the entry, the card fees
lifted with it, its split loans, and its installment plans, installments, allocations and
outside payments (`restoreEntry`), all with the entry's stamp. Also the two
places a retired tag link is revived by re-adding its tag (`tagsRepo.setTagsFor`,
`merchant-siblings-core`), which had the same bug. Splits and photos are never
tombstoned with their entry, and a plain transfer still cannot be restored. The local
column exists on those tables only; the wire and Convex carry it on every table, so
a table that becomes restorable needs the column, the stamp and an entry in
`RESTORABLE`. Keeping the account's ledger over this device's (`discardAccountLedger`)
copies the account's `restoredAt` onto the lifted local row, or the lift would lose on
era.

**Editing a whole installment plan.** Changing a purchase's price, count or dates
(`installmentsRepo.updatePurchase`, and `planRows` on the web) also writes `restoredAt`,
on every installment the plan keeps, the paid ones included. So does the MCP tool
`update_installment_plan` when one call changes several amounts, or an amount with the price. The rows only add up
together, and row-level R2 would let an edit of one installment, made on another device
without seeing the new plan, land among them. A new era makes the plan edit win over
those, and over any delete made before it, as a set. A delete made after it wins, as it
would had that device synced first: the plan loses that installment, and its amount. Payments are never written: they are their own rows and cover
whatever schedule wins, oldest first, so one made meanwhile on another device still
counts. An installment the edit adds takes its id from `(planId, sequence)`, so two
devices adding the fourth one write one row.

Three gaps stay open, all of them needing two offline devices to change the same purchase:

- Two whole-plan edits with different counts merge row by row. The later one wins the
  rows both kept, but one it did not know about, added by the other, stays live and the
  plan adds up to more than the price until it is edited again.
- The purchase is one row under R2, with no new era. A later edit of it on the other
  device, even of its category, brings back the old price while the plan keeps the new
  total. Saving the price again brings both back in step.
- A late fee added to an installment the other device's edit took off stays an expense on
  the card, but no installment counts it, as when that installment is deleted by hand.

**Split loans.** A loan's id is derived from `(expenseId, personId)`, so two devices
splitting the same expense offline write one row, and re-adding a removed person revives
its tombstone instead of minting a second loan. A pull also tombstones every live loan
whose `splitForId` points at a locally tombstoned entry, stamped with that entry's
`deletedAt`, so the entry's undo lifts the pair together even when the writer that deleted
the expense never knew its loans. The entry is the authority on its date, so a pull that
changes an entry moves each live loan beside its own without changing what the friend owes.
The move stamps the loan one tick past its own `updatedAt`, so it loses to any later edit.

**Builds that predate it.** An old build pushes no `restoredAt` and keeps the absorbing
rule. It rejects a restored row it pulls and moves its cursor past it, so it shows the
entry deleted; its own restores still never land. Migration 0034 sets
`syncRestoresReread` on a device that synced, and the next pull folds it into the
one-time re-read `syncReread` already drives: one walk from the start of the log over
the tables either asks for, after the main walk. Tables `syncReread` names are read
whole; `transactions` and `transactionTags` apply only rows that carry `restoredAt`. A
full cursor reset is not used because it would hand back the tombstone of every entry
restored before the fix. `replaceLocalFromAccount` clears the flag, having just read
the whole log under the new rule.

**Restores made before the fix.** They are live on the restoring device and deleted on
the server. The re-read runs after the main walk has served every tombstone the device
had not read, and a tombstone always won locally under the old rule, so a row live
here against a tombstone in the log was brought back here. When its `updatedAt` is
past the tombstone's `deletedAt`, which a restore always moved it to, the re-read
stamps `restoredAt` and the next push carries the restore. A row an archive restore put
back carries an older `updatedAt` and is left live on this device only, as is a restore
made on a clock running behind the deleter's: both as before the fix. Nothing is deleted
by the repair; the cost is that a restore made before an Erase data on another device
comes back, because the erase skipped it as already deleted.

**Neighbours.** The undo window lives before the write, so it never makes a tombstone.
Recently Deleted has no purge window and tombstones live forever, so there is no
purge to race. Purging early is how you get resurrections. Erase data tombstones live rows with `deletedAt: now`, which beats any
earlier restore. An archive carries `restoredAt` like any other column. A replicated row is
never hard-deleted: the `AFTER DELETE` triggers drop its outbox entry, so the delete never
reaches a peer, which keeps the row and pushes it back on its next write to it (a budget's
period rollover is one). Tombstone instead, as `budgets-core.ts` and `erase-core.ts` do. The
one exception is erasing everything, below, where the server writes the tombstones.

### Erasing everything

The phone drops its rows and seeds the default categories. The server does the rest
(`dataErasure`), because it alone reaches the other devices, the banks and the webhooks.

- **The moment is the server's.** The phone keeps when it was asked, on its own clock, and
  turns it into the server's time when it gets through. The mutation records it in
  `syncState.erasedAt` first and erases in pages after, so nothing comes back meanwhile.
- **A row let in says so.** The push that weighs a row marks it with the erase it passed
  (`sinceErase`) and its age on the server's clock (`writtenAt`), and the pages go by that. Not
  by `seq`: a row pushed while the pages ran has a later one and still can be old. `writtenAt`
  is what a second erase goes by, since `updatedAt` may have been raised to win. Only a ledger
  that was erased has these, so nobody else's rows change. `erasedClocks` is how far each
  device's clock was off at the moment, for the rows stored before it.
- **A row's age is the server's too.** Each push carries `sentAt`, and `now - sentAt` is how
  far that clock is off. An old row that arrives late gets a blank tombstone, never silence, so
  its device drops it. A tie, or a clock nobody measured, keeps the row.
- **Every push is weighed against what the erase leaves.** A stored row the pages have not
  reached yet is blanked first, by the push itself. One rule then covers both orders.
- **An old row can be there on purpose.** A guest's ledger or a backup is older than the erase
  and must get in. The phone says so with `broughtAt`, and keeps what it had noted for them. A
  profile the account itself made without a connection is not brought, however late it gets here,
  nor when Personal is confirmed after it (`isBrought`). A build that can't is known by its
  device: only one in `syncState.erasedDevices` had rows in what was erased. Ids no other
  install can have tell too, so shared ones (default categories, settings, a month's plan)
  don't.
- **A schedule must not go on from an erased entry.** A phone that has not heard charges it as
  a new entry, under a new id. `madeFrom` finds the entry it came from in the same push, since
  the id is derived from it, and refuses both. A push cut between the two (500 rows) lets the
  charge in.
- **The server leaves the default categories live** (`putBackStarters`), under the names the
  phone sent. They share their ids across devices, so a `dateCreated` past the moment is what
  tells a new one from the erased one.
- **A capture counts from when it was made.** Filed after the erase, it is written with the
  time of the capture. The phone that erased, or has heard, drops it before it is filed. One from
  an automation counts from when the server got it (`receivedAt`), and `inbox` leaves out those
  from before.
- **Settings are erased unless listed** (`KEPT_SETTINGS`). The web keeps rules, paused charges
  and merchant names in settings no phone declares.
- **A tombstone sent back is ignored.** Builds before this one stamp a currency on erased rows
  and push them all; answering each with a new tombstone would never end.
- **An owed erase has two halves**, the ledger's and the chats'. `everything: true` in
  `oriChatErasures` is the first one, and its end and the profiles it takes are one write. The
  chats can fail for days without holding up the sync.
- **Pulls wait.** `cloud-sync.ts` refuses to pull while this phone still owes a ledger, or the
  old rows would come down again. A page already on its way is dropped in the transaction that
  would write it (`unlessWiped`).
- **An owed erase belongs to who asked.** The request names them and the server refuses anyone
  else. The answer can still find someone else signed in, or their ledger here, so the write
  that takes the profiles looks at both. An adoption changes the rows and whose they are in
  one write, or the answer could land between them. A profile still waiting for another maker
  exists only on this phone, so its ledger and photos stay (`waitsForAnother`).
- **A phone goes by its own clock.** `erasedSeen` is the server's moment and `erasedHere` the
  same one on this phone, which is what its captures are dated by. The conversion can only err
  early: a capture from just before the erase may stay, a new one is never lost.
- **An erased profile that is open** learns it from its own pull, which names the erase only
  when the server erased that profile's row, or its ledger. One with no row on the server was
  made offline, so it hears of the account's last erase, and its `dateCreated` tells the phone
  whether that covers it. The phone goes back to Personal and deletes the ledger from there. If
  anything in it is from after the erase, the profile stays instead, with a neutral name and the
  starting categories, and the next sync clears the rest.
- **What is no row is cleaned up after** (`erased-traces.ts`): photo files, Spotlight, exports,
  the pickers' copies, Ori's outcomes. `erasedPhotos` lists the files by name and `eraseResidue`
  holds a number per erase, so a clean up only ticks off what it finished itself. A profile
  deleted long ago left files nobody lists, so what no ledger names goes too, once every one
  that stays could be read. `openKept` goes by the files, since a ledger can wait for an account
  that is not signed in.
- **The phone waits with a query** (`emptied`), and asks once. Repeating the mutation made it
  lose to the server's own pages, which rewrite the job it reads, and closed the socket.
- **A browser cleans up once per erase** (`apps/app/src/lib/erasure.ts`). Every tab learns of one
  from the `erasedAt` in its profile registry, and `outlayr-erased:<user>` keeps the last one dealt
  with. A tab reloads only after `emptied` answers, and only once nothing is typed or unsent in it.
  A push made offline waits for the connection before it is stamped with `sentAt`: Convex would
  replay the old stamp, and rows from before the erase would read as new.
- **Profiles that are or were shared are left out** by the server, whatever a phone sends. One
  that is being erased can't be shared until it is gone.
- **A photo is deleted from the bucket right after the check that no row names it**
  (`releasePhotos`), with one try. A retry that waited could take the photo of a new entry, so
  the cron checks again and asks again. Links stop at the moment of
  the erase: `readUrls` leaves out a photo only an erased row names.
- **Pages are cut by bytes, not only by rows**, since notes can be long, and the photo step
  shares its lookups among the ledgers it has to search.
- **A token that can't be opened is kept for at least a week**, with a try a day, in case the
  server's key is what is wrong. Dropping it is logged.

Known gap: a build without `sentAt`, on a phone whose clock is ahead, can bring back its edit to
a month's plan or to a setting.

Deploy the backend before any app that sends `sentAt`: an older one refuses the argument.

### R2 — Row-level last-writer-wins, not field-level

Greater `updatedAt` wins the **whole row**. At equal `updatedAt` the server takes a row
whose `amountUsd` is filled over one still waiting for a rate, then the greater
`deviceId`. The valuation step exists because `canonicalize-backfill.ts` values
transactions and budgets in place without moving `updatedAt`, so the device that valued
a row would otherwise lose the tie to a copy it had already read. A pending custom rate
is not "waiting"; `transactionPolicyTieDecision` settles it against an official backfill.

A device has no writer id for its local copy, so on a tie it takes the server's row
unless its own edit is still unsent. Two cases need more,
because the device clears its outbox once a push lands and would never read the winner
again:

- **It kept a tie for an unsent edit.** The cursor stops just before that row
  (`pulledRowFate`), so the pull after the push reads it again and takes whichever
  version won.
- **Its push lost outright,** to a row it had already read: an edit on a clock running
  behind, or a setting. The server gives the stored winner a fresh `seq` (`pushVerdict`).
  A tie is never handed back this way: in-place repairs tie, and handing them back would
  trade the repair back and forth on every pass.

Which way the server breaks a tie does not matter for convergence; flipping the
device's rule does.

Each `appMeta` setting records its edit time even while sync is off, and re-enabling
sync pushes that time. "Keep this phone's data" lifts it past the account's, like any
row. A default the device guessed (`Meta.seed`: the first currency, the 24-hour clock)
and a row from before migration 0057 carry no edit time and count as oldest
(`updatedAt` of 0).

*Defence.* Fields on a transaction are not independently meaningful.
`amount`, `currency`, `date`, `amountUsd`, `exchangeRate` and `exchangeRateType` are a
frozen tuple — `keptCanonical` (`src/data/transactions-core.ts`) exists precisely to
keep them moving together, and its comment spells out that re-deriving the canonical USD
figure later is unsafe. A field-level merge would happily pair device A's new `amount` with
device B's stale `amountUsd`, silently misstating the figure every cross-currency total is
built from. The row is also the unit the user edits: one form, one Save, one `updatedAt`.

### R3 — Invariants Convex cannot hold are restored on the client

- `budgets`: if two non-deleted rows share a `categoryId`, keep the winner by
  (`updatedAt`, `localId`) and release the loser — `categoryId: null` plus a tombstone —
  which then pushes back and converges the other device. Resolved at the write
  (`resolveBudgetCategory`), because the local UNIQUE index would refuse the second row
  before any pass afterwards could run.
- `transactionTags`: same rule on `(transactionId, tagId)` (`resolveTagLink`). The loser
  cannot be released by nulling a column — both halves are NOT NULL — so it is written
  tombstoned, which the partial index accepts, and stays queued so the device pushes its
  own correction.
- `mainBudget`: same, on the whole table, as a reconcile pass after the batch — it is a
  singleton by convention only, so two live rows can coexist long enough to compare.

The tie-break for these three is `keepsTheSlot` (`src/data/sync-engine-core.ts`): later `updatedAt` wins,
then the greater id. Both devices hold the same pair and so pick the same survivor, which is
the only property the rule needs. They are the client's job because they are *local*
constraints (`src/db/schema.ts`, `src/data/budgets-core.ts`) and because tombstoning
through the normal path keeps the tombstone in the same replication stream as everything
else.

For recurring charges different zones can mint different UTC ids for one step. A
user deletion keeps the slot. Between two live carriers a change to the generated
schedule takes priority. Otherwise the smallest id wins. Keeping both charges after
an edit or restore leaves just one carrier, since a carrier without its period would
start a second chain. An offline edit that meets a synthetic tombstone keeps its
original slot until the rival arrives, even across pull pages.

An unedited loser releases the slot and queues a tombstone marked `duplicate/<id>`.
These stay out of Recently Deleted and the orphaned schedule repair. Tags, splits
and attachments count as edits even if the purchase stamp never moved. A fee follows
its purchase and an edited fee protects the pair. The applier checks after the
outbox clear so a child on a later page still triggers the same deletion plan and
queues its corrections. An ordinary deletion still follows R1.
A period-less peer can only match a scheduled monthly or yearly charge when the
anchor window, rule, price and both ids prove a common parent.

---

## 5. Identity of a row across devices

**Local ids are usable as global keys. No separate sync id is needed.**

`newId()` returns a v4 UUID.
Every user table's primary key is one,
minted on the device before the row is ever saved, so collision across devices is not a
practical concern and a row keeps its identity from creation through a first sync that may
be months later. That is exactly the property a sync id would have been introduced to
provide. The Convex `_id` is an implementation detail of the replica; `localId` is the key.

One real caveat, and it is not solved by ids:

**Seeded categories exist on every device before it syncs.** Their ids are derived from the
name (`seededCategoryId`), so two devices upsert the same rows instead of doubling them. But a
device that keeps them to itself leaves an account whose entries name categories it never
received, and the next device replaces its own with none. Builds before this rule did that to
every account started from an untouched phone.

A seed nobody edited goes up with `updatedAt` 0, from the web as from a phone, so a later
install never beats an edit another device made first and has yet to send. A currency nobody
chose carries no edit time either, and signing in never stamps it. Translating a seed adds one
millisecond to its version for the same reason.

Those accounts are repaired by the first device that finds them, once per ledger on the phone
(`starting-categories.ts`, after a caught-up pass with nothing queued) and on load in the web's
Personal ledger. For each seeded id the account's log never held, live or deleted, the phone
sends its own row with the person's edits, or puts the seed back with `updatedAt` 0. Any real edit
or delete is newer, so two devices can repair at once and one still offline still wins. A live category of the
same name and kind takes the seed's place unless something live uses the seed's id. An account
set up on the web from another app's export has no seeds on purpose, so unused ones come back
only with a sign that a phone kept them: a live reference, some of the seeds but not all, no
category ever, or the phone's own rows. A joined profile is left to its owner's devices.

### Rows saved from an Ori chat

A change Ori proposed can be saved on two phones before they sync, so its rows do not get random ids. `changeRowIds` (`apps/native/src/data/ori-changes-core.ts`) builds each one from the chat's `threadId`, the `changeId`, its position in the change and a slot, usually the table. Both phones write the same rows and R1 and R2 merge them: money is never doubled, and a change undone on one phone stays undone when the other saves it later.

- **Never change the namespace, a slot name or the order of the parts.** Another version of the app would give the same change other ids and enter it twice. A new table a change can write needs a slot in its `newId(slot)` call, or its rows double.
- **The user id is not a part**, so the rows stay the same when a guest's chats move to an account.
- **New categories and tags keep random ids.** Two phones can each add "Pets"; no money doubles, and the person merges them.
- **A write that joins several changes takes the ids of the first one.** Another phone may have saved that one alone, before the rest was proposed, and an undo has to reach the same row. If any of them was saved or undone already, the whole write is refused and the plan is read again, because its fields come from all of them.
- **An outcome the server took stays on the phone**, marked as sent. An edit leaves no row of its own to find, so this is what stops it from being carried out again.
- **Accepted gap.** An entry saved on phone A and corrected there by hand is replaced by the same change saved later on phone B, if B had not synced. R2 has no way to tell the correction from the first save.
