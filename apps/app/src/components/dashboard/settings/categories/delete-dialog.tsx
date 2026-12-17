import { Link } from "@tanstack/react-router";
import { useRef, useState } from "react";
import { useIntlayer } from "react-intlayer";

import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { Button } from "@/components/ui/button";
import { FormError } from "@/components/ui/form-error";

import { SettingsDialogFrame } from "../dialog-footer";
import { categoryDeleteCheck } from "./model";
import type { CategoryDeleteCheck } from "./model";
import { useCategoryWrites } from "./write";

function LinkedPrompt({ check, onClose }: { check: CategoryDeleteCheck; onClose: () => void }) {
    const copy = useIntlayer("dashboard-categories");
    const cancel = useRef<HTMLButtonElement>(null);
    const name = check.target.name ?? "";
    let hint = check.children > 0 ? copy.moveHintChildren({ name }) : null;
    if (check.parent) {
        hint = copy.moveHintParent({ name, parent: check.parent.name ?? "" });
    }
    return (
        <SettingsDialogFrame
            description={
                <span className="grid gap-2 text-wrap wrap-anywhere">
                    {/* Entries moved while open still offer no delete here: the person starts again. */}
                    <span>
                        {check.linked > 0 ? copy.deleteLinked({ count: check.linked, name }) : copy.deleteChanged}
                    </span>
                    <span>{copy.moveHint}</span>
                    {hint ? <span>{hint}</span> : null}
                </span>
            }
            footer={
                <>
                    <Button onClick={onClose} ref={cancel} type="button" variant="ghost">
                        {copy.cancel}
                    </Button>
                    {/* All dates, filtered to the top-level category. Nothing is preselected or moved. */}
                    <Button
                        variant="default"
                        nativeButton={false}
                        render={<Link search={{ category: check.filterId, span: "all" }} to="/transactions" />}
                    >
                        {copy.openTransactions}
                    </Button>
                </>
            }
            initialFocus={cancel}
            onOpenChange={(next) => (next ? undefined : onClose())}
            open
            role="alertdialog"
            showCloseButton={false}
            title={copy.deleteTitle}
        >
            {null}
        </SettingsDialogFrame>
    );
}

function EmptyPrompt({
    check,
    onDeleted,
    onClose,
}: {
    check: CategoryDeleteCheck;
    onDeleted: () => void;
    onClose: () => void;
}) {
    const copy = useIntlayer("dashboard-categories");
    const writes = useCategoryWrites();
    const name = check.target.name ?? "";
    const cancel = useRef<HTMLButtonElement>(null);
    // The effects last shown; a delete applies only against those, so a change first needs a look.
    const [seen, setSeen] = useState(check.stamp);
    const [noticed, setNoticed] = useState(false);
    // Two clicks in one frame would flush the first delete's Undo before the dialog closes.
    const sent = useRef(false);
    const changed = check.stamp !== seen;
    return (
        <SettingsDialogFrame
            description={
                <span className="grid gap-2 text-wrap wrap-anywhere">
                    <span>{copy.deleteEmpty({ name })}</span>
                    {check.children > 0 ? <span>{copy.deleteChildren({ count: check.children })}</span> : null}
                    {check.budget ? <span>{copy.deleteBudget}</span> : null}
                </span>
            }
            footer={
                <>
                    <Button onClick={onClose} ref={cancel} type="button" variant="ghost">
                        {copy.cancel}
                    </Button>
                    <Button
                        onClick={() => {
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
                        type="button"
                        variant="destructive"
                    >
                        {copy.delete}
                    </Button>
                </>
            }
            initialFocus={cancel}
            onOpenChange={(next) => (next ? undefined : onClose())}
            open
            role="alertdialog"
            showCloseButton={false}
            title={copy.deleteTitle}
        >
            {changed || noticed ? <FormError className="app-rise-in">{copy.deleteChanged}</FormError> : null}
        </SettingsDialogFrame>
    );
}

function LastPrompt({ onClose }: { onClose: () => void }) {
    const copy = useIntlayer("dashboard-categories");
    const cancel = useRef<HTMLButtonElement>(null);
    return (
        <SettingsDialogFrame
            description={copy.deleteLast}
            footer={
                <Button onClick={onClose} ref={cancel} type="button" variant="ghost">
                    {copy.cancel}
                </Button>
            }
            initialFocus={cancel}
            onOpenChange={(next) => (next ? undefined : onClose())}
            open
            role="alertdialog"
            showCloseButton={false}
            title={copy.deleteTitle}
        >
            {null}
        </SettingsDialogFrame>
    );
}

function DeletePrompt({
    check,
    onClose,
    onDeleted,
}: {
    check: CategoryDeleteCheck;
    onClose: () => void;
    onDeleted: () => void;
}) {
    if (check.last) {
        return <LastPrompt onClose={onClose} />;
    }
    if (check.linked > 0) {
        return <LinkedPrompt check={check} onClose={onClose} />;
    }
    return <EmptyPrompt check={check} onClose={onClose} onDeleted={onDeleted} />;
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
    if (check === null) {
        return null;
    }
    let mode = "empty";
    if (check.last) {
        mode = "last";
    } else if (check.linked > 0) {
        mode = "linked";
    }
    return (
        <DeletePrompt check={check} key={`${check.target.localId}:${mode}`} onClose={onClose} onDeleted={onDeleted} />
    );
}
