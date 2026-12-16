import { createToaster } from "panelui-web/toast";
import { useIntlayer } from "react-intlayer";

import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { useLedgerCommitter } from "@/components/dashboard/shell/ledger-committer";
import type { ToastSurface } from "@/components/dashboard/shell/ledger-committer";
import type { Ledger } from "@/lib/dashboard-series-ledger";
import { deletionOf } from "@/lib/delete-writes";
import { useDisplayFormat } from "@/lib/ledger-settings";

// Held outside React: useToast() subscribes its caller, and subscribing this screen loops the renderer.
export const deleteToasts = createToaster();

export const entryNotices: ToastSurface = { holdMs: 6000, toasts: deleteToasts };

/** Hides entries at once in a held commit, so Undo is a local rollback. */
function detailOf(ledger: Ledger, ids: readonly string[], money: ReturnType<typeof useDisplayFormat>["money"]) {
    const wanted = new Set(ids);
    const entries = ledger.books.transactions.filter((row) => wanted.has(row.localId) && row.deletedAt === null);
    const transfers = ledger.books.transfers.filter((row) => wanted.has(row.localId) && row.deletedAt === null);
    if (entries.length === 1 && transfers.length === 0) {
        const [row] = entries;
        if (row === undefined) {
            return undefined;
        }
        const category = ledger.books.categories.find((each) => each.localId === row.categoryId);
        const name = row.note.trim() || category?.name || "";
        const amount = money(row.amount, row.currency ?? ledger.currency);
        return name === "" ? amount : `${name} · ${amount}`;
    }
    if (transfers.length === 1 && entries.length === 0) {
        const [row] = transfers;
        if (row === undefined) {
            return undefined;
        }
        const from = ledger.accounts.get(row.fromAccountId)?.name ?? "";
        const to = ledger.accounts.get(row.toAccountId)?.name ?? "";
        const where = from || to ? `${from} → ${to}` : "";
        const amount = money(row.fromAmount, row.fromCurrency);
        return where === "" ? amount : `${where} · ${amount}`;
    }
    if (entries.length === 0 && transfers.length === 0) {
        return undefined;
    }
    const names = [...new Set(entries.map((row) => row.note.trim()).filter((name) => name !== ""))];
    const name = names.length === 1 && names[0] ? names[0] : String(entries.length + transfers.length);
    // Amounts sit in each entry's own currency, so a total only reads true when they all share one.
    const currencies = new Set(entries.map((row) => row.currency ?? ledger.currency));
    const [currency] = currencies;
    if (transfers.length > 0 || currencies.size !== 1 || currency === undefined) {
        return name;
    }
    const total = entries.reduce((sum, row) => sum + (row.income ? row.amount : -row.amount), 0);
    return `${name} · ${money(Math.abs(total), currency)}`;
}
export function useDeleteEntries() {
    const { ledger } = useDashboard();
    const committer = useLedgerCommitter(entryNotices);
    const { money } = useDisplayFormat();
    const { deleted } = useIntlayer("dashboard-transactions");
    return (ids: Iterable<string>) => {
        const wanted = [...ids];
        const current = committer.current();
        const { count, rows } = deletionOf(current.books, wanted, Date.now());
        if (count > 0) {
            committer.commitWithUndo(rows, {
                detail: detailOf(ledger, wanted, money),
                failed: deleted.failed.value,
                text: count === 1 ? deleted.one.value : deleted.many({ count }).value,
            });
        }
    };
}
