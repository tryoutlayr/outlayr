import { lastBy } from "@outlayr/money/memo";
import { useIntlayer, useLocale } from "react-intlayer";

import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { UNCATEGORIZED_ID } from "@/lib/dashboard-series-ledger";
import { useTagBooks } from "@/lib/ledger-db";
import type { Tag } from "@/lib/ledger-db";
import { liveTags } from "@/lib/rule-writes";

import { catalogOf } from "../home/catalog";
import { titled } from "../home/format";
import type { FoldedRow, TableRow } from "../home/rows";
import { importStore, useImportHistory } from "../import/store";
import type { ImportRecord } from "../import/store";
import { usePreloadEmailParts } from "./email-parts";
import { narrowed, querySort, rangeOf, rowSearch, sortedRows, taggedIds } from "./model";
import type { Range, Sort, Span } from "./options";
import type { SavedView } from "./saved-views";
import { useEmailNames, useEmailQuestions } from "./use-email-questions";

export interface ListParams {
    accounts: readonly string[];
    batch?: string;
    categories: readonly string[];
    custom: Partial<Range>;
    max: number | null;
    merchants: readonly string[];
    min: number | null;
    q: string;
    sort: Sort;
    span: Span | undefined;
    tags: readonly string[];
}

const importedIdsOf = lastBy((batch: ImportRecord) => new Set([...batch.entryIds, ...batch.transferIds]));
const NO_TAGS: readonly Tag[] = [];

export function useLedgerList(userId: string | undefined, batchId: string | undefined, views: readonly SavedView[]) {
    const needsHistory = batchId !== undefined || views.some((each) => each.params.batch !== undefined);
    const history = useImportHistory(needsHistory && userId ? importStore(userId) : null);
    const { filters, ledger } = useDashboard();
    const { uncategorized } = useIntlayer("dashboard-home");
    const { transferName } = useIntlayer("dashboard-ledger");
    const { locale } = useLocale();
    const tagBooks = useTagBooks();
    const catalog = catalogOf(ledger);
    const tags = liveTags(tagBooks);
    const byTag = new Map(tags.map((tag) => [tag.localId, tag]));
    const linked = new Map<string, Tag[]>();
    for (const link of tagBooks.links) {
        const tag = byTag.get(link.tagId);
        if (link.deletedAt === null && tag) {
            linked.set(link.transactionId, [...(linked.get(link.transactionId) ?? []), tag]);
        }
    }
    const tagsOf = (id: string) => linked.get(id) ?? NO_TAGS;
    const questions = useEmailQuestions(ledger);
    const { review } = questions;
    usePreloadEmailParts(questions.byRow.size > 0);
    const emailName = useEmailNames();
    const books = new Map(ledger.books.categories.map((row) => [row.localId, row]));
    const account = (id: string | null) => (id === null ? "" : (ledger.accounts.get(id)?.name ?? ""));
    const category = (id: string | null) => {
        if (id === null || id === UNCATEGORIZED_ID) {
            return id === null ? "" : uncategorized.value;
        }
        const found = ledger.categories.get(id) ?? books.get(id);
        return found?.name ? titled(found.name, locale) : "";
    };
    const names = {
        account,
        category,
        merchant: (row: TableRow) =>
            "fromId" in row
                ? transferName({ from: account(row.fromId), to: account(row.toId) }).value
                : emailName(row, books.get(row.categoryId ?? "")?.name) || category(row.topId),
    };
    const transferNotes = new Map(ledger.books.transfers.map((move) => [move.localId, move.note]));
    const text = (row: FoldedRow) =>
        "fromId" in row
            ? `${names.merchant(row)} ${transferNotes.get(row.id) ?? ""}`
            : [
                  names.merchant(row),
                  names.category(row.topId),
                  names.category(row.categoryId),
                  names.account(row.accountId),
                  catalog.transaction(row.id)?.details ?? "",
                  ...tagsOf(row.id).map((tag) => `#${tag.name}`),
              ].join(" ");
    const liveTagIds = new Set(tags.map((tag) => tag.localId));
    const refine = (params: ListParams, found: readonly FoldedRow[], sort: Sort) => {
        const kept = narrowed(found, {
            merchants: params.merchants,
            tagged: taggedIds(
                tagBooks.links,
                liveTagIds,
                params.tags,
                found.map((row) => row.id)
            ),
        });
        return sortedRows(
            ledger,
            kept,
            sort,
            { category: (row) => ("fromId" in row ? "" : names.category(row.topId)), merchant: names.merchant },
            locale
        );
    };
    const batchOf = (id: string) => history.find((record) => record.id === id && record.undoneAt === null);
    const posted = rowSearch(ledger, text);
    const saved = rowSearch(ledger, text);
    const scheduled = rowSearch({ ...ledger, rows: ledger.upcoming, parts: ledger.upcomingParts, transfers: [] }, text);
    const rows = (params: ListParams, source: "posted" | "saved" = "posted") => {
        const batch = params.batch === undefined ? null : batchOf(params.batch);
        if (batch === undefined) {
            return [];
        }
        const range = rangeOf(
            { custom: params.custom, key: filters.period.key, span: params.span },
            ledger.firstDayOfMonth
        );
        const search = source === "saved" ? saved : posted;
        const listed = search({
            accounts: params.accounts,
            importedIds: batch ? importedIdsOf(batch) : undefined,
            categories: params.categories,
            max: params.max,
            min: params.min,
            q: params.q,
            range,
            sort: querySort(params.sort),
            type: undefined,
        });
        return refine(params, listed, params.sort);
    };
    const upcoming = (params: ListParams) =>
        refine(
            params,
            scheduled({
                accounts: params.accounts,
                categories: params.categories,
                max: params.max,
                min: params.min,
                q: params.q,
                range: null,
                sort: "oldest",
                type: undefined,
            }),
            "oldest"
        );
    const transferNote = (id: string) => transferNotes.get(id) ?? "";
    return { batchOf, catalog, names, questions, review, rows, tags, tagsOf, text, transferNote, upcoming };
}

export type LedgerList = ReturnType<typeof useLedgerList>;
