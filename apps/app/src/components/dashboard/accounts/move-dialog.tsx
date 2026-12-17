import LinkSquare02Icon from "@hugeicons/core-free-icons/LinkSquare02Icon";
import { accountLook } from "@outlayr/money/ledger-log";
import { Link } from "@tanstack/react-router";
import { useId, useState } from "react";
import type { ReactNode } from "react";
import { useIntlayer } from "react-intlayer";

import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { useLedgerCommitter } from "@/components/dashboard/shell/ledger-committer";
import { merchantOf } from "@/components/dashboard/transactions/entry-form-parts";
import { AccountTile } from "@/components/ledger/tiles";
import { Button } from "@/components/ui/button";
import { DialogFrame } from "@/components/ui/dialog";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { Ledger } from "@/lib/dashboard-series-ledger";
import type { LedgerBooks } from "@/lib/ledger-books";
import { recordBooks } from "@/lib/ledger-db";

import { useLedgerDb } from "./flows";
import { Glyph } from "./glyph";
import { movePlan, moveTargets } from "./move-entries";

type Account = LedgerBooks["accounts"][number];

function Row({ children, label }: { children: ReactNode; label: ReactNode }) {
    return (
        <div className="text-app-label flex min-h-9 items-center justify-between gap-3 border-b py-1.5 last:border-b-0">
            <span className="text-muted-foreground min-w-0">{label}</span>
            <span className="dash-figure shrink-0 font-mono whitespace-nowrap tabular-nums">{children}</span>
        </div>
    );
}

export function MoveDialog({
    account,
    onClose,
    onExited,
    open,
}: {
    account: Account;
    onClose: () => void;
    onExited?: () => void;
    open: boolean;
}) {
    const { ledger } = useDashboard();
    const db = useLedgerDb();
    const committer = useLedgerCommitter();
    const { flows } = useIntlayer("dashboard-accounts");
    const { form } = useIntlayer("dashboard-transactions");
    const baseId = useId();
    const fromId = `${baseId}-from`;
    const toLabelId = `${baseId}-to`;
    const [toId, setToId] = useState<string | null>(null);
    const [changed, setChanged] = useState(false);
    const targets = moveTargets(ledger.books, account.localId);
    const to = targets.find((row) => row.localId === toId);
    const planOf = (current: Ledger, id: string, at: number) =>
        movePlan(
            current,
            recordBooks(db),
            account.localId,
            id,
            (values) => form.feeNote({ merchant: merchantOf(current, values) }).value,
            at
        );
    const preview = to ? planOf(ledger, to.localId, ledger.now) : null;
    const ready = preview?.kind === "ready" && preview.count > 0 ? preview : null;
    const move = () => {
        if (!ready || !to) {
            return;
        }
        // oxlint-disable-next-line react/purity -- runs on a click, not during render.
        const plan = planOf(committer.current(), to.localId, Date.now());
        // A sync or another tab may have changed what the preview counted; show the new counts before anything moves.
        if (plan.kind !== "ready" || plan.stamp !== ready.stamp) {
            setChanged(true);
            return;
        }
        onClose();
        committer.commitWithUndo(plan.rows, {
            failed: flows.moveFailed({ name: account.name }).value,
            text: flows.moved({ count: plan.count, name: to.name }).value,
        });
    };
    let note: string | null = null;
    if (ledger.opening !== null || preview?.kind === "partial") {
        note = flows.moveLoading.value;
    } else if ((toId !== null && !to) || preview?.kind === "gone") {
        note = flows.moveGone.value;
    } else if (preview?.kind === "ready" && preview.count === 0) {
        note = flows.moveNone({ name: to?.name ?? "" }).value;
    }
    return (
        <DialogFrame
            footer={
                <>
                    <Button onClick={onClose} type="button" variant="secondary">
                        {flows.cancel}
                    </Button>
                    <Button disabled={ready === null} onClick={move} type="button" variant="default">
                        {flows.moveTitle}
                    </Button>
                </>
            }
            onOpenChange={(next) => (next ? null : onClose())}
            onOpenChangeComplete={(next) => (next ? null : onExited?.())}
            open={open}
            title={flows.moveTitle}
        >
            <Field>
                <FieldLabel htmlFor={fromId}>{flows.moveFrom}</FieldLabel>
                <Input disabled id={fromId} readOnly value={account.name} />
            </Field>
            <Field>
                <FieldLabel id={toLabelId}>{flows.moveTo}</FieldLabel>
                <Select
                    items={targets.map((row) => ({ label: row.name, value: row.localId }))}
                    onValueChange={(next) => {
                        if (next === null) {
                            return;
                        }
                        setToId(next);
                        setChanged(false);
                    }}
                    value={to ? to.localId : null}
                >
                    <SelectTrigger aria-labelledby={toLabelId}>
                        {to ? <AccountTile account={accountLook(to)} size="sm" /> : null}
                        <SelectValue placeholder={flows.movePick.value} />
                    </SelectTrigger>
                    <SelectContent>
                        {targets.map((row) => (
                            <SelectItem key={row.localId} value={row.localId}>
                                <AccountTile account={accountLook(row)} size="sm" />
                                {row.name}
                            </SelectItem>
                        ))}
                    </SelectContent>
                </Select>
            </Field>
            {preview?.kind === "ready" ? (
                <div>
                    <Row label={flows.moveCount}>{preview.count}</Row>
                    {preview.foreign > 0 ? <Row label={flows.moveForeign}>{preview.foreign}</Row> : null}
                    {preview.locked > 0 ? <Row label={flows.moveLocked}>{preview.locked}</Row> : null}
                    {preview.review > 0 ? <Row label={flows.moveReview}>{preview.review}</Row> : null}
                </div>
            ) : null}
            {preview?.kind === "ready" && preview.review > 0 ? (
                <Button
                    className="gap-1.5 self-center"
                    nativeButton={false}
                    onClick={onClose}
                    render={<Link search={{ accounts: account.localId, span: "all" }} to="/transactions" />}
                    size="sm"
                    variant="ghost"
                >
                    {flows.moveOpenTransactions}
                    <Glyph className="text-muted-foreground" icon={LinkSquare02Icon} size={16} />
                </Button>
            ) : null}
            {changed ? (
                <p className="text-app-warn text-app-label text-wrap" role="alert">
                    {flows.moveChanged}
                </p>
            ) : null}
            {note ? <p className="text-muted-foreground text-app-label text-wrap">{note}</p> : null}
        </DialogFrame>
    );
}
