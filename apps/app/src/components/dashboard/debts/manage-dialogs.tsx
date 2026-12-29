import { useOnMount } from "@outlayr/shared/lifecycle";
import { useLocation, useNavigate } from "@tanstack/react-router";
import { useId, useRef, useState } from "react";
import type { ReactNode } from "react";
import { useIntlayer } from "react-intlayer";

import { useLedgerDb } from "@/components/dashboard/accounts/flows";
import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { useLedgerCommitter } from "@/components/dashboard/shell/ledger-committer";
import { Button } from "@/components/ui/button";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { deletedAccount } from "@/lib/account-writes";
import { useEntryOwnership } from "@/lib/entry-ownership";
import { ledgerBooks } from "@/lib/ledger-db";
import { useDisplayFormat } from "@/lib/ledger-settings";
import { viewTransition } from "@/lib/motion";

import { DebtConfirm, DebtShell } from "./dialog-shell";
import { useWrite } from "./dialog-support";
import type { DebtRow } from "./model";
import { DebtForm, FieldErrorText } from "./money-fields";
import { renamedPerson } from "./writes";

const FIELD_LABEL = "text-app-muted text-app-label font-medium";

export function RenameDialog({
    onClose,
    onExited,
    open,
    row,
}: {
    onClose: () => void;
    onExited?: () => void;
    open: boolean;
    row: DebtRow;
}) {
    const db = useLedgerDb();
    const { cancel, form, rename } = useIntlayer("dashboard-debts");
    const write = useWrite();
    const formId = useId();
    const inputRef = useRef<HTMLInputElement>(null);
    const [name, setName] = useState(row.account.name);
    const [tried, setTried] = useState(false);
    const empty = name.trim() === "";
    const shownInvalid = tried && empty;
    useOnMount(() => {
        inputRef.current?.select();
    });
    const submit = (at: number) => {
        setTried(true);
        const account = ledgerBooks(db).accounts.find((each) => each.localId === row.account.id);
        if (empty || !account) {
            return;
        }
        if (name.trim() !== account.name) {
            void write([renamedPerson(account, name, at)], rename.saved.value);
        }
        onClose();
    };
    return (
        <DebtShell
            footer={
                <>
                    <Button onClick={onClose} type="button" variant="outline">
                        {cancel}
                    </Button>
                    <Button
                        className={shownInvalid ? "opacity-50" : undefined}
                        disabled={shownInvalid}
                        form={formId}
                        type="submit"
                        variant="default"
                    >
                        {form.save}
                    </Button>
                </>
            }
            initialFocus={() => inputRef.current}
            onClose={onClose}
            onExited={onExited}
            open={open}
            title={rename.title({ name: row.account.name })}
        >
            <DebtForm formId={formId} onSubmit={submit}>
                <Field className="gap-1.5" data-invalid={shownInvalid ? true : undefined}>
                    <FieldLabel className={FIELD_LABEL} htmlFor={`${formId}-name`}>
                        {form.name}
                    </FieldLabel>
                    <Input
                        aria-invalid={shownInvalid || undefined}
                        id={`${formId}-name`}
                        onChange={(event) => setName(event.target.value)}
                        ref={inputRef}
                        value={name}
                    />
                    {shownInvalid ? <FieldErrorText>{rename.required}</FieldErrorText> : null}
                </Field>
            </DebtForm>
        </DebtShell>
    );
}

export function DeleteDialog({
    onClose,
    onExited,
    open,
    row,
}: {
    onClose: () => void;
    onExited?: () => void;
    open: boolean;
    row: DebtRow;
}) {
    const db = useLedgerDb();
    const committer = useLedgerCommitter();
    const { cancel, delete: copy } = useIntlayer("dashboard-debts");
    const confirm = useIntlayer("dashboard-debts-dialogs").deleteConfirm;
    const { bulk } = useIntlayer("dashboard-ledger");
    const { ledger } = useDashboard();
    const { takesOthers } = useEntryOwnership();
    const { money } = useDisplayFormat();
    const navigate = useNavigate();
    const cancelRef = useRef<HTMLButtonElement>(null);
    const onDetail = useLocation({ select: (location) => location.pathname !== "/debts" });
    const count = row.facts.movements.length;
    const amount = money(row.amount, row.account.currency);
    const person = open ? ledger.books.accounts.find((each) => each.localId === row.account.id) : undefined;
    const blocked = person !== undefined && takesOthers(deletedAccount(ledger.books, person, 0));
    let body: ReactNode = count === 1 ? confirm.bodyOne({ amount }) : confirm.body({ amount, count });
    if (blocked) {
        body = bulk.holdsOthers;
    }
    const remove = () => {
        const books = ledgerBooks(db);
        const account = books.accounts.find((each) => each.localId === row.account.id);
        onClose();
        if (!account) {
            return;
        }
        committer.commitWithUndo(deletedAccount(books, account, Date.now()), {
            after: onDetail
                ? navigate({ to: "/debts", viewTransition: viewTransition("push-left", { back: true }) })
                : undefined,
            failed: copy.failed.value,
            text: copy.toast({ name: row.account.name }).value,
        });
    };
    return (
        <DebtConfirm
            description={body}
            footer={
                <>
                    <Button onClick={onClose} ref={cancelRef} type="button" variant="outline">
                        {cancel}
                    </Button>
                    <Button disabled={blocked} onClick={remove} type="button" variant="destructive">
                        {copy.confirm}
                    </Button>
                </>
            }
            initialFocus={() => cancelRef.current}
            onClose={onClose}
            onExited={onExited}
            open={open}
            title={confirm.title({ name: row.account.name })}
        />
    );
}
