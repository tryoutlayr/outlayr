import { catalogOf } from "@/components/dashboard/home/catalog";
import { titled } from "@/components/dashboard/home/format";
import { openAccounts } from "@/lib/dashboard-series-ledger";
import type { Ledger, LedgerRow } from "@/lib/dashboard-series-ledger";

const ENTRY_LIMIT = 5;
const GROUP_LIMIT = 3;

interface Found {
    accounts: { id: string; name: string }[];
    categories: { color: string; count: number; id: string; name: string }[];
    entries: { details: string; name: string; row: LedgerRow }[];
    merchants: { count: number; name: string }[];
}

export function paletteResults(
    ledger: Ledger,
    needle: string,
    names: { category: (id: string) => string; details: (id: string) => string }
): Found {
    const has = (text: string) => text.toLocaleLowerCase().includes(needle);
    const entries: Found["entries"] = [];
    const merchants = new Map<string, Found["merchants"][number]>();
    const categoryCounts = new Map<string, number>();
    for (let index = ledger.rows.length - 1; index >= 0; index -= 1) {
        const row = ledger.rows[index];
        if (!row || row.feeFor !== null) {
            continue;
        }
        categoryCounts.set(row.topId, (categoryCounts.get(row.topId) ?? 0) + 1);
        const name = row.note.trim() || names.category(row.topId);
        const details = names.details(row.id);
        if (entries.length < ENTRY_LIMIT && (has(name) || has(details))) {
            entries.push({ details: has(name) ? "" : details, name, row });
        }
        const merchant = row.note.trim();
        if (merchant !== "" && has(merchant)) {
            const key = merchant.toLocaleLowerCase();
            const seen = merchants.get(key) ?? { count: 0, name: merchant };
            merchants.set(key, { ...seen, count: seen.count + 1 });
        }
    }
    const categories = [...ledger.categories.values()]
        .filter((category) => has(names.category(category.id)))
        .slice(0, GROUP_LIMIT)
        .map((category) => ({
            color: category.color,
            count: categoryCounts.get(category.id) ?? 0,
            id: category.id,
            name: names.category(category.id),
        }));
    const accounts = openAccounts(ledger.books)
        .filter((row) => has(row.name))
        .slice(0, GROUP_LIMIT)
        .map((row) => ({ id: row.localId, name: row.name }));
    return { accounts, categories, entries, merchants: [...merchants.values()].slice(0, GROUP_LIMIT) };
}

const lastSearch = new WeakMap<Ledger, { found: Found; key: string }>();

// The compiler keys this component on `search`, so the urgent render of every keystroke reaches here with the
// old deferred needle; remembering the last search per ledger keeps that render from scanning every row.
export function paletteSearch(ledger: Ledger, needle: string, locale: string) {
    const key = `${locale}\u0000${needle}`;
    const last = lastSearch.get(ledger);
    if (last?.key === key) {
        return last.found;
    }
    const found = paletteResults(ledger, needle, {
        category: (id) => {
            const name = ledger.categories.get(id)?.name;
            return name ? titled(name, locale) : "";
        },
        details: (id) => catalogOf(ledger).transaction(id)?.details ?? "",
    });
    lastSearch.set(ledger, { found, key });
    return found;
}
