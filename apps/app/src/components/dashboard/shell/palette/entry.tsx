import ArrowUpRight01Icon from "@hugeicons/core-free-icons/ArrowUpRight01Icon";
import Delete02Icon from "@hugeicons/core-free-icons/Delete02Icon";
import MagicWand01Icon from "@hugeicons/core-free-icons/MagicWand01Icon";
import PencilEdit02Icon from "@hugeicons/core-free-icons/PencilEdit02Icon";
import Tag01Icon from "@hugeicons/core-free-icons/Tag01Icon";
import TickDouble02Icon from "@hugeicons/core-free-icons/TickDouble02Icon";
import { useNavigate } from "@tanstack/react-router";
import { useIntlayer } from "react-intlayer";

import { catalogOf } from "@/components/dashboard/home/catalog";
import { useCategoryName } from "@/components/dashboard/home/format";
import { foldFees } from "@/components/dashboard/home/rows";
import type { FoldedRow } from "@/components/dashboard/home/rows";
import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { askAllFields } from "@/components/dashboard/transactions/all-fields";
import { useCategoryOptions } from "@/components/dashboard/transactions/entry-form-parts";
import { useRowWrites } from "@/components/dashboard/transactions/row-actions";
import { useDeleteEntries } from "@/components/dashboard/transactions/use-delete";
import { editableDoc } from "@/lib/bulk-writes";
import { shownOf } from "@/lib/dashboard-series-ledger";
import type { Ledger } from "@/lib/dashboard-series-ledger";
import { useEntryOwnership } from "@/lib/entry-ownership";
import { useDisplayFormat } from "@/lib/ledger-settings";
import { viewTransition } from "@/lib/motion";
import { normalizeTagName } from "@/lib/rule-writes";

import { usePaletteClaim } from "../palette-claim";
import { matching, PaletteList, rowIcon } from "./list";
import type { PaletteGroup, PaletteRow } from "./list";
import { usePalette } from "./pages";

type EntryRow = Extract<FoldedRow, { income: boolean }>;

/** An entry by its id, among those counted and those still to come. */
export function entryOf(ledger: Ledger, id: string): EntryRow | null {
    const rows = [...ledger.rows, ...ledger.upcoming].filter((row) => row.id === id || row.feeFor === id);
    const found = foldFees(rows).find((row) => row.id === id);
    return found && "income" in found ? found : null;
}

export function useEntryName() {
    const categoryName = useCategoryName();
    const { ledger } = useDashboard();
    return (row: EntryRow) => {
        const category = ledger.categories.get(row.topId);
        return row.note.trim() || (category ? categoryName(category) : "");
    };
}

/** What can be done to an entry, open on the screen or not. */
export function useEntryRows() {
    const { close, createRule, leave } = usePalette();
    const { ledger } = useDashboard();
    const navigate = useNavigate();
    const claim = usePaletteClaim();
    const writes = useRowWrites();
    const deleteEntries = useDeleteEntries();
    const { deletesOthers } = useEntryOwnership();
    const words = useIntlayer("dashboard-ledger");
    const { bulk, detail } = useIntlayer("dashboard-transactions");
    const open = (id: string) =>
        navigate({
            search: (prev) => ({ accounts: prev.accounts, entry: id }),
            to: "/transactions",
            viewTransition: viewTransition("push-left"),
        });
    const isOpen = (id: string) => claim.entry?.row.id === id;
    return {
        open: (id: string) => {
            leave(() => {
                void open(id);
            });
        },
        rows: (row: FoldedRow): PaletteRow[] => {
            const { id } = row;
            const filed = !("fromId" in row) && row.feeFor === null;
            const reviewable = filed && row.at <= ledger.now && catalogOf(ledger).transaction(id)?.unreviewed === true;
            const editable =
                "fromId" in row
                    ? ledger.books.transfers.some((each) => each.localId === id && each.deletedAt === null)
                    : editableDoc(ledger.books, id) !== undefined;
            return [
                ...(filed
                    ? [
                          {
                              icon: rowIcon(Tag01Icon),
                              label: words.bulk.setCategory.value,
                              page: `entry-category:${id}` as const,
                              value: "entry-action-category",
                          },
                      ]
                    : []),
                ...(reviewable
                    ? [
                          {
                              icon: rowIcon(TickDouble02Icon),
                              label: words.review.mark.value,
                              run: () => {
                                  close();
                                  writes.reviewed([id]);
                              },
                              value: "entry-action-reviewed",
                          },
                      ]
                    : []),
                ...(filed
                    ? [
                          {
                              icon: rowIcon(MagicWand01Icon),
                              label: bulk.createRule.value,
                              run: () => {
                                  close();
                                  createRule([row]);
                              },
                              value: "entry-action-rule",
                          },
                      ]
                    : []),
                ...(editable
                    ? [
                          {
                              icon: rowIcon(PencilEdit02Icon),
                              label: detail.allFields.value,
                              run: () =>
                                  leave(() => {
                                      askAllFields(id);
                                      if (!isOpen(id)) {
                                          void open(id);
                                      }
                                  }),
                              value: "entry-action-fields",
                          },
                      ]
                    : []),
                ...(deletesOthers(id)
                    ? []
                    : [
                          {
                              destructive: true,
                              icon: rowIcon(Delete02Icon),
                              label: words.bulk.delete.value,
                              run: () => {
                                  close();
                                  if (claim.entry && isOpen(id)) {
                                      claim.entry.onDelete();
                                      return;
                                  }
                                  deleteEntries([id]);
                              },
                              value: "entry-action-delete",
                          },
                      ]),
            ];
        },
    };
}

export function EntryPage({ id }: { id: string }) {
    const { query } = usePalette();
    const { ledger } = useDashboard();
    const { money } = useDisplayFormat();
    const { palette: shell } = useIntlayer("dashboard-shell");
    const nameOf = useEntryName();
    const { open, rows } = useEntryRows();
    const row = entryOf(ledger, id);
    if (row === null) {
        return <PaletteList groups={[]} />;
    }
    const shown = shownOf(ledger, row);
    return (
        <PaletteList
            groups={matching(
                [
                    {
                        aside: money(row.income ? shown.amount : -shown.amount, shown.currency),
                        heading: nameOf(row),
                        key: "entry",
                        rows: [
                            {
                                icon: rowIcon(ArrowUpRight01Icon),
                                label: shell.open.value,
                                run: () => open(id),
                                value: "entry-open",
                                verb: "go",
                            },
                            ...rows(row),
                        ],
                    },
                ],
                query
            )}
        />
    );
}

function EntryCategories({ row }: { row: EntryRow }) {
    const { close, query } = usePalette();
    const { ledger } = useDashboard();
    const { palette: shell } = useIntlayer("dashboard-shell");
    const { bulk } = useIntlayer("dashboard-ledger");
    const { record } = useIntlayer("dashboard-transactions");
    const { categorize, categorizeAsNew } = useRowWrites();
    const options = useCategoryOptions(ledger, row.income);
    const current = row.categoryId ?? row.topId;
    const name = normalizeTagName(query);
    const groups = matching(
        [
            {
                heading: shell.categories,
                key: "categories",
                rows: options.map((option) => ({
                    checked: option.value === current,
                    icon: option.icon,
                    label: option.label,
                    run: () => {
                        close();
                        categorize(row, option.value);
                    },
                    value: option.value,
                    verb: "choose",
                })),
            },
        ],
        query
    );
    const added: PaletteGroup = {
        heading: bulk.setCategory,
        key: "new",
        rows: [
            {
                detail: name,
                icon: rowIcon(Tag01Icon),
                label: record.addCategory.value,
                run: () => {
                    close();
                    categorizeAsNew(row, name);
                },
                value: "add-category",
            },
        ],
    };
    return <PaletteList groups={name === "" ? groups : [...groups, added]} />;
}

export function EntryCategoryPage({ id }: { id: string }) {
    const { ledger } = useDashboard();
    const row = entryOf(ledger, id);
    return row === null ? <PaletteList groups={[]} /> : <EntryCategories row={row} />;
}
