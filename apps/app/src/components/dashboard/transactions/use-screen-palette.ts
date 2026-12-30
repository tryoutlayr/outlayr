import Delete02Icon from "@hugeicons/core-free-icons/Delete02Icon";
import MagicWand01Icon from "@hugeicons/core-free-icons/MagicWand01Icon";
import PencilEdit02Icon from "@hugeicons/core-free-icons/PencilEdit02Icon";
import Tag01Icon from "@hugeicons/core-free-icons/Tag01Icon";
import TickDouble02Icon from "@hugeicons/core-free-icons/TickDouble02Icon";
import { useMirror } from "@outlayr/shared/lifecycle";
import { useIntlayer } from "react-intlayer";

import { claimModK, claimPaletteEntry } from "@/components/dashboard/shell/palette-claim";
import { editableDoc } from "@/lib/bulk-writes";
import type { Ledger } from "@/lib/dashboard-series-ledger";
import { useEntryOwnership } from "@/lib/entry-ownership";

import type { FoldedRow } from "../home/rows";
import type { LedgerList } from "./use-ledger-list";

interface ScreenPaletteInput {
    docked: boolean;
    ledger: Ledger;
    list: LedgerList;
    onCategory: () => void;
    onDelete: () => void;
    onEditAll: () => void;
    onOpenSelection: () => void;
    onReview: () => void;
    onRule: () => void;
    pickedCount: number;
    selected: FoldedRow | null;
}

/**
 * Mod+K belongs to the app palette. A screen only claims it while rows are checked, and lends the open entry's
 * actions to the palette through the same claim.
 */
export function useScreenPalette({
    docked,
    ledger,
    list,
    onCategory,
    onDelete,
    onEditAll,
    onOpenSelection,
    onReview,
    onRule,
    pickedCount,
    selected,
}: ScreenPaletteInput) {
    const words = useIntlayer("dashboard-ledger");
    const { deletesOthers } = useEntryOwnership();
    const legacy = useIntlayer("dashboard-transactions");
    const entryNeedsReview =
        selected !== null &&
        !("fromId" in selected) &&
        selected.feeFor === null &&
        selected.at <= ledger.now &&
        list.catalog.transaction(selected.id)?.unreviewed === true;
    const entryEditable =
        selected !== null &&
        ("fromId" in selected
            ? ledger.books.transfers.some((each) => each.localId === selected.id && each.deletedAt === null)
            : editableDoc(ledger.books, selected.id) !== undefined);
    const entryHasCategory = selected !== null && !("fromId" in selected) && selected.feeFor === null;
    const actions =
        selected === null
            ? []
            : [
                  ...(entryHasCategory
                      ? [
                            {
                                icon: Tag01Icon,
                                key: "category",
                                label: words.bulk.setCategory.value,
                                onSelect: onCategory,
                            },
                        ]
                      : []),
                  ...(entryNeedsReview
                      ? [
                            {
                                icon: TickDouble02Icon,
                                key: "reviewed",
                                label: words.review.mark.value,
                                onSelect: onReview,
                            },
                        ]
                      : []),
                  ...(entryHasCategory
                      ? [
                            {
                                icon: MagicWand01Icon,
                                key: "rule",
                                label: legacy.bulk.createRule.value,
                                onSelect: onRule,
                            },
                        ]
                      : []),
                  ...(entryEditable
                      ? [
                            {
                                icon: PencilEdit02Icon,
                                key: "fields",
                                label: legacy.detail.allFields.value,
                                onSelect: onEditAll,
                            },
                        ]
                      : []),
                  ...(deletesOthers(selected.id)
                      ? []
                      : [
                            {
                                destructive: true,
                                icon: Delete02Icon,
                                key: "delete",
                                label: words.bulk.delete.value,
                                onSelect: onDelete,
                            },
                        ]),
              ];
    const signature = actions.map((action) => `${action.key}:${action.label}`).join("|");
    useMirror([pickedCount], () => (pickedCount > 0 ? claimModK(onOpenSelection) : undefined));
    useMirror([docked, selected?.id, signature], () =>
        docked && selected !== null && actions.length > 0
            ? claimPaletteEntry({ actions, title: words.selection.thisEntry.value })
            : undefined
    );
}
