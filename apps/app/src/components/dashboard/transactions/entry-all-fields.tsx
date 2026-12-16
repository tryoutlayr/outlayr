import { useRef } from "react";
import { useIntlayer } from "react-intlayer";

import { useAccountFlows } from "@/components/dashboard/accounts/flows";
import { useDashboard } from "@/components/dashboard/shell/dashboard";
import type { Ledger } from "@/lib/dashboard-series-ledger";
import type { Doc } from "@/lib/entry-writes";
import { useDisplayFormat } from "@/lib/ledger-settings";
import { photoSrc } from "@/lib/photo-src";

import { catalogOf } from "../home/catalog";
import { useCategoryName } from "../home/format";
import { figureOf } from "../home/rows";
import type { FoldedRow } from "../home/rows";
import { EntryEditor } from "./entry-form";
import { InstallmentLine, RecurringLine } from "./entry-links";
import type { EntryPaneProps } from "./entry-pane";
import { PaneDone, PaneShell, usePaneKeys } from "./entry-pane-shell";
import { EntryRecord } from "./entry-record";
import { TransferEditor } from "./transfer-editor";
import { useHandler } from "./use-handler";

type EntryRow = Extract<FoldedRow, { income: boolean }>;

export function TransferAllFields({
    active,
    doc,
    keys,
    onClose,
    onDelete,
    onDone,
    onStep,
    step,
}: {
    active: boolean;
    doc: Ledger["books"]["transfers"][number];
    keys: "inline" | "sheet";
    onClose: () => void;
    onDelete: () => void;
    onDone: () => void;
    onStep: (by: 1 | -1) => void;
    step?: "next" | "prev";
}) {
    const { detail } = useIntlayer("dashboard-transactions");
    usePaneKeys({ active, mode: keys, onCategory: undefined, onClose, onDelete, onStep });
    return (
        <PaneShell
            foot={
                <span className="ms-auto">
                    <PaneDone onClick={onDone}>{detail.done}</PaneDone>
                </span>
            }
            step={step}
        >
            <TransferEditor doc={doc} onDelete={onDelete}>
                {null}
            </TransferEditor>
        </PaneShell>
    );
}

export function EntryAllFields({
    active,
    doc,
    keys,
    onClose,
    onDelete,
    onEditAllDone,
    onEditMerchant,
    onStep,
    revision = 0,
    row,
    step,
}: Omit<EntryPaneProps, "row"> & { doc: Doc; row: EntryRow }) {
    const { ledger } = useDashboard();
    const { open } = useAccountFlows();
    const { detail } = useIntlayer("dashboard-transactions");
    const categoryName = useCategoryName();
    const { money } = useDisplayFormat();
    const raw = catalogOf(ledger).transaction(row.id);
    const top = ledger.categories.get(row.topId);
    const merchantName = row.note.trim() || (top ? categoryName(top) : "");
    const categoryTrigger = useRef<HTMLButtonElement>(null);
    const openCategory = useHandler(() => {
        categoryTrigger.current?.click();
    });
    usePaneKeys({
        active,
        mode: keys,
        onCategory: openCategory,
        onClose,
        onDelete,
        onStep,
    });
    const logAgain = () => {
        onClose();
        open({ from: row.id, kind: "entry" });
    };
    return (
        <PaneShell
            foot={
                <span className="ms-auto">
                    <PaneDone onClick={onEditAllDone}>{detail.done}</PaneDone>
                </span>
            }
            step={step}
        >
            <EntryEditor
                autoAmountFocus={false}
                categoryTrigger={categoryTrigger}
                doc={doc}
                imageUrl={photoSrc(raw?.imageKey)}
                key={`${doc.localId}:${revision}`}
                onDelete={onDelete}
                onEditMerchant={row.feeFor === null && onEditMerchant ? () => onEditMerchant(row.id) : undefined}
                onLogAgain={logAgain}
                total={money(
                    row.income ? figureOf(ledger, row).amount : -figureOf(ledger, row).amount,
                    ledger.currency,
                    "always"
                )}
            >
                <EntryRecord editable entry={doc} merchant={merchantName} />
            </EntryEditor>
            {(raw?.recurringType ?? 0) > 0 ? <RecurringLine id={row.id} /> : null}
            <InstallmentLine installmentId={raw?.installmentId} plannedOnly rowId={row.id} />
        </PaneShell>
    );
}
