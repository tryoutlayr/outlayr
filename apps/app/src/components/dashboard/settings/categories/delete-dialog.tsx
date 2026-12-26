import { useOnChange } from "@outlayr/shared/lifecycle";
import { Link } from "@tanstack/react-router";
import { useRef, useState } from "react";
import type { ReactNode, RefObject } from "react";
import { useIntlayer } from "react-intlayer";

import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { Button } from "@/components/ui/button";
import { FormError } from "@/components/ui/form-error";

import { SettingsDialogFrame } from "../dialog-footer";
import { categoryDeleteCheck } from "./model";
import type { CategoryDeleteCheck } from "./model";
import { useCategoryWrites } from "./write";

export interface CategoryDeleteStep {
    cancelRef: RefObject<HTMLButtonElement | null>;
    children: ReactNode;
    description: ReactNode;
    footer: ReactNode;
    title: ReactNode;
}

/** The delete question and its guards, so an editor can show the same step inside its own dialog. */
export function useCategoryDeletePrompt({
    id,
    onClose,
    onDeleted,
}: {
    id: string | null;
    onClose: () => void;
    onDeleted: () => void;
}): CategoryDeleteStep | null {
    const { ledger } = useDashboard();
    const writes = useCategoryWrites();
    const copy = useIntlayer("dashboard-categories");
    const cancel = useRef<HTMLButtonElement>(null);
    const found = id === null ? null : categoryDeleteCheck(ledger.books, id);
    // The closing editor keeps its confirm step after its own delete; a category deleted elsewhere drops it.
    const [deleted, setDeleted] = useState<CategoryDeleteCheck | null>(null);
    if (id === null && deleted !== null) {
        setDeleted(null);
    }
    const check = found ?? (id === null ? null : deleted);
    let mode = "none";
    if (check !== null) {
        if (check.last) {
            mode = "last";
        } else if (check.linked > 0) {
            mode = "linked";
        } else {
            mode = "empty";
        }
    }
    const viewKey = check === null ? "" : `${check.target.localId}:${mode}`;
    const [state, setState] = useState({ key: viewKey, seen: check?.stamp ?? "", noticed: false });
    if (state.key !== viewKey) {
        setState({ key: viewKey, seen: check?.stamp ?? "", noticed: false });
    }
    const sent = useRef(false);
    // An undone delete can be asked again from the same mounted editor.
    useOnChange([viewKey], () => {
        sent.current = false;
    });
    if (check === null) {
        return null;
    }
    const name = check.target.name ?? "";
    if (check.last) {
        return {
            cancelRef: cancel,
            children: null,
            description: copy.deleteLast,
            footer: (
                <Button onClick={onClose} ref={cancel} type="button" variant="ghost">
                    {copy.cancel}
                </Button>
            ),
            title: copy.deleteTitle,
        };
    }
    if (check.linked > 0) {
        let hint = check.children > 0 ? copy.moveHintChildren({ name }) : null;
        if (check.parent) {
            hint = copy.moveHintParent({ name, parent: check.parent.name ?? "" });
        }
        return {
            cancelRef: cancel,
            children: null,
            description: (
                <span className="grid gap-2 text-wrap wrap-anywhere">
                    {/* Entries moved while open still offer no delete here: the person starts again. */}
                    <span>
                        {check.linked > 0 ? copy.deleteLinked({ count: check.linked, name }) : copy.deleteChanged}
                    </span>
                    <span>{copy.moveHint}</span>
                    {hint ? <span>{hint}</span> : null}
                </span>
            ),
            footer: (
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
            ),
            title: copy.deleteTitle,
        };
    }
    const changed = check.stamp !== state.seen;
    return {
        cancelRef: cancel,
        children: changed || state.noticed ? <FormError className="app-rise-in">{copy.deleteChanged}</FormError> : null,
        description: (
            <span className="grid gap-2 text-wrap wrap-anywhere">
                <span>{copy.deleteEmpty({ name })}</span>
                {check.children > 0 ? <span>{copy.deleteChildren({ count: check.children })}</span> : null}
                {check.budget ? <span>{copy.deleteBudget}</span> : null}
            </span>
        ),
        footer: (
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
                            setState({ key: viewKey, seen: check.stamp, noticed: true });
                            return;
                        }
                        const outcome = writes.remove(check.target.localId, state.seen);
                        if (outcome === "deleted" || outcome === "gone") {
                            sent.current = true;
                            setDeleted(check);
                            onDeleted();
                            return;
                        }
                        setState((last) => ({ ...last, noticed: true }));
                    }}
                    type="button"
                    variant="destructive"
                >
                    {copy.delete}
                </Button>
            </>
        ),
        title: copy.deleteTitle,
    };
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
    const step = useCategoryDeletePrompt({ id, onClose, onDeleted });
    if (step === null) {
        return null;
    }
    return (
        <SettingsDialogFrame
            description={step.description}
            footer={step.footer}
            initialFocus={step.cancelRef}
            onOpenChange={(next) => (next ? undefined : onClose())}
            open
            role="alertdialog"
            showCloseButton={false}
            title={step.title}
        >
            {step.children}
        </SettingsDialogFrame>
    );
}
