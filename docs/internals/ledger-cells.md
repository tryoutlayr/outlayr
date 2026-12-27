# Ledger cells: balances without reading every row

A balance is a sum over every money row an account ever had. The phone sums in SQLite and is fast. The web has no local copy, so a page that shows one balance had to pull the whole ledger first. `ledgerCells` is the server's sum, kept so a page can read balances from a document a month.

## What a cell is

`ledgerCellsOf` (`packages/money/src/ledger-cells.ts`) folds live rows into cells keyed by place, UTC day, currency and direction. An outside payment is placed by its order, not an account, because the order can change accounts later. The reader resolves it.

The table is not synced: the rows stay the truth and the cells can be dropped and rebuilt at any time.

## The rule that keeps them right

A day's cells are recomputed from that day's live rows. They are never adjusted by the difference a write made. So the upkeep after a write and a full rebuild run the same function over the same rows, in `seq` order, and write the same floats.

Every server-side write to `transactions`, `transfers`, `outsidePayments` or `outsideMoves` must call `scheduleCellRefresh` with the row's date, and with its old date when it moved. A writer that skips it leaves a wrong balance on the web that nothing will correct.

The write increments the pending batch count and schedules the refresh. The refresh reads and folds the affected days after the write. Each batch decrements the count within its rebuild generation. Readers use the rows while any batch is pending. If the count stays positive for five minutes, the next build request starts a new generation. Jobs from the old generation can no longer decrement the count. Older pending counts without a timestamp qualify immediately.

## State

- A `version` other than `LEDGER_CELLS_VERSION` means older code built the cells. Bump it when a cell changes shape or meaning.
- `building: true` also covers a month that outgrew a document. A reader must use the rows. A refresh that hits the cap moves `run` on, so a rebuild still walking cannot finish and vouch for the month it could not store.
- Writes that land during a rebuild refresh their own days, and the walk overwrites those months from the rows when it reaches them. A step whose `run` is no longer current stops, so starting over a stuck rebuild is safe.

## Accounts projection

The last refresh batch and the end of a rebuild schedule `ledgerCells.project`. It stores the opening at the start of the month twelve months back, the ledger sequence, and whether any earlier transfers exist in `syncState.accountProjection`. The same pass folds openings for Home and Budgets at thirteen months and Transactions at one month. An opening above 32 KiB is left to the live fold. An older projection without these fields remains readable. The normal sync push can carry the openings forward only when both the old and new dates fall inside every stored window and neither account nor plan mappings changed. Bank and assistant writes use the same ledger clock.

An Accounts read needs a matching cutoff and sequence, a completed build and no pending refreshes. After a month change or on an existing ledger without a projection, the first miss asks `ledgerCells.build` to prepare one. The projection shares the ledger's deletion lifecycle. Unsupported openings, including ones over 32 KiB of serialized cells, retain only a fallback marker until the clock or month changes. No rates are frozen into the projection.

## Personal transaction window

After the opening refresh, `ledgerCells.projectWindow` maintains one server-side `ledgerWindows` document per personal ledger. When the sequence bounds the whole ledger to 5,000 entries, a rebuild attempts to include every transaction, even tombstones. A complete snapshot stays complete through incremental updates while it fits. Otherwise the projection covers live transactions starting thirteen months back. A refresh replaces changed IDs, including date moves, from the sequence index. More than 256 changes trigger a bounded rebuild. A partial bulk read, unsupported values, a small ledger or a window above 768 KiB leaves a fallback marker. Deleting the account removes the document and blocks queued writers.

Bump `WINDOW_VERSION` when the transaction wire format changes or a backfill rewrites rows without advancing their sequence. Both readers and incremental refreshes ignore windows with an older or missing version.

A sync pull can only use a complete snapshot at the authenticated ledger's current sequence. Absence of the complete flag means older history might be missing. A compact page that fits the entire log can filter packed columns directly. Even transactions skipped because the browser already holds them count toward the scanned cursor. Small deltas still read the sequence index.

A recent read filters the projected rows at its own cutoff. The schedule index supplies recurring entries regardless of age. Live reads remain available while the projection is missing or stale, and a compact visit can request a build. No browser storage is needed.

### Monthly Home totals

The same window can hold up to 32 KiB of income and spending grouped by account and UTC month. The first and last days form separate groups to accommodate local month boundaries. Each group carries its earliest and latest instant. The web reader rejects a group spanning more than one ledger month.

Only a personal `sync.bootstrap` with `home: true`, an exact sequence and a matching window can use this summary. It supplements the thirteen-month opening with movements up to the start of the month two months ago. The projection sums bounded whole minor units and falls back for recurring entries in that interval, mixed currencies and unsupported precision. A live transfer, outside movement or rollover budget in the read also keeps the ordinary page. Existing windows without the field remain usable and request a refresh. An explicit null records that the window was checked.

## Reading them: the opening

`sync.pullRecent({ since, tables })` gives a page the rows it draws and one figure for everything older (`opening`). It floors `since` to a UTC day and returns:

- `rows` include every live repeating transaction whatever its date, because upcoming charges are worked out from the schedule.
- `through` is the last seq at the same snapshot. The browser's first pull hands it back with `since` and the tables, so `pullSinceV2` skips the rows this answer already sent.
- `null` when the cells are absent, stale or building. The caller then pulls the whole ledger and calls `ledgerCells.build`.

The fold has one rule. A cell in the account's own currency, or any cell of a USD account, is read as stored, so those collapse to one row per currency and direction. A foreign cell in a non-USD account is converted at its day's rate and rounded, so it keeps its day and leg: merging two of them changes the cents.

The own-currency balance of a non-USD account with foreign entries can read a few cents off where the owner's day is not the UTC day. The full ledger groups those by local day and the cells by UTC day. Every main-currency figure matches exactly (`packages/money/src/ledger-cells.test.ts`).

## Installments counted by month refuse a light read

With `installmentsByMonth` on, a purchase counts on the days its installments are due, so spending in the window can come from a purchase older than the cutoff. The plan and its installments arrive in full, but the old purchase does not, and its price, category and split live on that row. The opening cannot replace it, because it only knows balances. So `viewCovered` refuses Home and Budgets while a live plan has an installment due from the cutoff on and its purchase is missing, and the server sends the whole ledger. Accounts shows no spending totals and keeps its light read. Transactions lists and totals entries on their own day, never the spending view, so it keeps its one-month light read.

The monthly Home totals have already added each purchase to its own month and cannot be cut. A plan whose purchase or installments fall before the summary ends refuses the summary, and so does one whose purchase is missing, because its date is then unknown. The ordinary thirteen-month page is tried next. Neither check looks at the current time, so a cached answer stays valid as installments fall due.

## Why not the Convex aggregate component

`@convex-dev/aggregate` keeps one sum per aggregate under one key per document. A cell needs four sums (amount, USD amount, unconverted amount, count), a transfer is two places, and the day's rate needs a sum per day, which is one range call per day. A user's ledger is small enough that forty month documents read faster than that tree, and the component needs its own backfill either way.
