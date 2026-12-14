import { Link } from "@tanstack/react-router";
import { AlertDialog } from "panelui-web/alert-dialog";
import { useRef, useState } from "react";
import { useIntlayer } from "react-intlayer";

import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { AlertDialogContent } from "@/components/ui/alert-dialog-content";
import { FormError } from "@/components/ui/form-error";

import { categoryDeleteCheck } from "./model";
import type { CategoryDeleteCheck } from "./model";
import { useCategoryWrites } from "./write";

function LinkedBody({ check }: { check: CategoryDeleteCheck }) {
    const copy = useIntlayer("dashboard-categories");
    const name = check.target.name ?? "";
    let hint = check.children > 0 ? copy.moveHintChildren({ name }) : null;
    if (check.parent) {
        hint = copy.moveHintParent({ name, parent: check.parent.name ?? "" });
    }
    return (
        <>
            <AlertDialog.Title>{copy.deleteTitle}</AlertDialog.Title>
            <AlertDialog.Description className="grid gap-2 text-wrap wrap-anywhere">
                {/* Entries moved while open still offer no delete here: the person starts again. */}
                <span>{check.linked > 0 ? copy.deleteLinked({ count: check.entries, name }) : copy.deleteChanged}</span>
                <span>{copy.moveHint}</span>
                {hint ? <span>{hint}</span> : null}
            </AlertDialog.Description>
            <AlertDialog.Footer className="max-sm:grid max-sm:gap-2">
                <AlertDialog.Cancel className="text-foreground">{copy.cancel}</AlertDialog.Cancel>
                {/* All dates, filtered to the top-level category. Nothing is preselected or moved. */}
                <AlertDialog.Action
                    render={<Link search={{ category: check.filterId, span: "all" }} to="/transactions" />}
                >
                    {copy.openTransactions}
                </AlertDialog.Action>
            </AlertDialog.Footer>
        </>
    );
}

function EmptyBody({ check, onDeleted }: { check: CategoryDeleteCheck; onDeleted: () => void }) {
    const copy = useIntlayer("dashboard-categories");
    const writes = useCategoryWrites();
    const name = check.target.name ?? "";
    // The effects last shown; a delete applies only against those, so a change first needs a look.
    const [seen, setSeen] = useState(check.stamp);
    const [noticed, setNoticed] = useState(false);
    // Two clicks in one frame would flush the first delete's Undo before the dialog closes.
    const sent = useRef(false);
    const changed = check.stamp !== seen;
    return (
        <>
            <AlertDialog.Title>{copy.deleteTitle}</AlertDialog.Title>
            <AlertDialog.Description className="grid gap-2 text-wrap wrap-anywhere">
                <span>{copy.deleteEmpty({ name })}</span>
                {check.children > 0 ? <span>{copy.deleteChildren({ count: check.children })}</span> : null}
                {check.budget ? <span>{copy.deleteBudget}</span> : null}
            </AlertDialog.Description>
            {changed || noticed ? <FormError className="app-rise-in">{copy.deleteChanged}</FormError> : null}
            <AlertDialog.Footer className="max-sm:grid max-sm:gap-2">
                <AlertDialog.Cancel className="text-foreground">{copy.cancel}</AlertDialog.Cancel>
                <AlertDialog.Action
                    onClick={(event) => {
                        event.preventDefault();
                        if (sent.current) {
                            return;
                        }
                        if (changed) {
                            setSeen(check.stamp);
                            setNoticed(true);
                            return;
                        }
                        const outcome = writes.remove(check.target.localId, seen);
                        if (outcome === "deleted" || outcome === "gone") {
                            sent.current = true;
                            onDeleted();
                            return;
                        }
                        setNoticed(true);
                    }}
                >
                    {copy.delete}
                </AlertDialog.Action>
            </AlertDialog.Footer>
        </>
    );
}

function DeleteBody({ check, onDeleted }: { check: CategoryDeleteCheck; onDeleted: () => void }) {
    // Opened with entries, it never turns into a delete under the pointer: the person starts again.
    const [blocked] = useState(check.linked > 0);
    const linked = blocked || check.linked > 0;
    return (
        <AlertDialogContent className="max-w-[448px]" tone={linked ? undefined : "destructive"}>
            {linked ? <LinkedBody check={check} /> : <EmptyBody check={check} onDeleted={onDeleted} />}
        </AlertDialogContent>
    );
}

/** Confirms a category delete against the live books, and refuses one with entries filed under it. */
export function DeleteCategoryDialog({
    id,
    onClose,
    onDeleted = onClose,
}: {
    id: string | null;
    onClose: () => void;
    onDeleted?: () => void;
}) {
    const { ledger } = useDashboard();
    const check = id === null ? null : categoryDeleteCheck(ledger.books, id);
    return (
        <AlertDialog onOpenChange={(next) => next || onClose()} open={check !== null}>
            {check === null ? null : <DeleteBody check={check} key={check.target.localId} onDeleted={onDeleted} />}
        </AlertDialog>
    );
}
