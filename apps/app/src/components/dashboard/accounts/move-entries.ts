import { isPerson } from "@outlayr/money/account-kind";

import { bulkEdited, editableDoc, toAccount } from "@/lib/bulk-writes";
import { openAccounts } from "@/lib/dashboard-series-ledger";
import type { Ledger } from "@/lib/dashboard-series-ledger";
import { isFinanced } from "@/lib/entry-writes";
import type { EntryValues } from "@/lib/entry-writes";
import type { CommitRow } from "@/lib/ledger-committer";
import type { RecordBooks } from "@/lib/ledger-db";

import { queryRows } from "../transactions/model";

export type MovePlan =
    | { kind: "gone" | "partial" }
    | {
          kind: "ready";
          /** Entries that move, each with its card fee. */
          count: number;
          /** Moving entries kept in a currency other than the destination's. */
          foreign: number;
          /** Transfers, plan entries, orphan fees and scheduled entries: Accounts never moves them. */
          locked: number;
          /** Entries that need an edit of their own, because moving them would change more than where they sit. */
          review: number;
          rows: CommitRow[];
          /** Changes when anything the preview counted changes, so a stale preview never commits. */
          stamp: string;
      };

/** Where a bulk move may land: an open account that holds money, never a person. */
export const moveTargets = (books: Ledger["books"], fromId: string) =>
    openAccounts(books).filter((row) => row.localId !== fromId && !isPerson(row));

interface Money {
    amount: number;
    amountUsd?: number | null;
    currency?: string | null;
}

const sameMoney = (row: CommitRow | undefined, doc: Money) =>
    row?.table === "transactions" &&
    row.deletedAt === null &&
    row.fields.amount === doc.amount &&
    (row.fields.amountUsd ?? null) === (doc.amountUsd ?? null) &&
    (row.fields.currency ?? null) === (doc.currency ?? null);

/**
 * Moving every posted entry of `fromId` to `toId`, through the bulk bar's own rules. Whatever those rules would
 * also re-price (a fee that changes currency, a USD value re-frozen), a split's loan or a schedule waits for an
 * edit of its own, so a bulk move only ever changes where money sat.
 */
export function movePlan(
    ledger: Ledger,
    records: RecordBooks,
    fromId: string,
    toId: string,
    feeNoteOf: (values: EntryValues) => string,
    at: number
): MovePlan {
    if (ledger.opening !== null) {
        return { kind: "partial" };
    }
    const { books } = ledger;
    const from = books.accounts.find((row) => row.localId === fromId && row.deletedAt === null);
    const to = moveTargets(books, fromId).find((row) => row.localId === toId);
    if (!from || !to) {
        return { kind: "gone" };
    }
    const fees = new Map<string, (typeof books.transactions)[number]>();
    for (const row of books.transactions) {
        if (row.deletedAt === null && row.feeForId != null && !fees.has(row.feeForId)) {
            fees.set(row.feeForId, row);
        }
    }
    const loaned = new Set(
        books.transfers.flatMap((row) => (row.deletedAt === null && row.splitForId != null ? [row.splitForId] : []))
    );
    const listed = queryRows(
        ledger,
        {
            accounts: [fromId],
            categories: [],
            max: null,
            min: null,
            q: "",
            range: null,
            sort: "newest",
            type: undefined,
        },
        () => ""
    );
    const scheduled = ledger.upcoming.filter((row) => row.accountId === fromId && row.feeFor === null).length;
    let locked = scheduled;
    let held = 0;
    const candidates = new Map<string, (typeof books.transactions)[number]>();
    const stamps: string[] = [];
    for (const row of listed) {
        const doc = "fromId" in row ? undefined : editableDoc(books, row.id);
        if (!doc || isFinanced(books, doc)) {
            locked += 1;
            continue;
        }
        const fee = fees.get(doc.localId);
        stamps.push(`${doc.localId}:${doc.updatedAt}:${fee?.updatedAt ?? ""}`);
        // A schedule's next charges follow its account, and a split's loan stays on the account that paid.
        if (doc.recurringType > 0 || loaned.has(doc.localId)) {
            held += 1;
            continue;
        }
        candidates.set(doc.localId, doc);
    }
    const edited = bulkEdited(ledger, records, candidates.keys(), toAccount(to.localId), feeNoteOf, at);
    const byId = new Map(edited.rows.map((row) => [row.localId, row]));
    // A fee the edit would create from nothing is new money, so its entry waits too.
    const charged = new Set(
        edited.rows.flatMap((row) =>
            row.table === "transactions" &&
            !candidates.has(row.localId) &&
            fees.get(String(row.fields.feeForId))?.localId !== row.localId
                ? [String(row.fields.feeForId)]
                : []
        )
    );
    const kept = new Set<string>();
    let count = 0;
    let foreign = 0;
    for (const [id, doc] of candidates) {
        const fee = fees.get(id);
        if (!byId.has(id)) {
            continue;
        }
        if (
            charged.has(id) ||
            !sameMoney(byId.get(id), doc) ||
            (fee !== undefined && !sameMoney(byId.get(fee.localId), fee))
        ) {
            held += 1;
            continue;
        }
        kept.add(id);
        if (fee) {
            kept.add(fee.localId);
        }
        count += 1;
        foreign += (doc.currency ?? ledger.currency) === to.currency ? 0 : 1;
    }
    return {
        count,
        foreign,
        kind: "ready",
        locked,
        review: held + edited.skipped,
        rows: edited.rows.filter((row) => kept.has(row.localId)),
        stamp: [to.localId, to.currency, locked, count, held, edited.skipped, ...stamps].join("|"),
    };
}
