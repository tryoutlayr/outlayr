import ArrowDown01Icon from "@hugeicons/core-free-icons/ArrowDown01Icon";
import ArrowUpRight01Icon from "@hugeicons/core-free-icons/ArrowUpRight01Icon";
import { accountLook } from "@outlayr/money/ledger-log";
import { Link } from "@tanstack/react-router";
import { Button } from "panelui-web/button";
import { Dialog } from "panelui-web/dialog";
import { Field } from "panelui-web/field";
import { Input } from "panelui-web/input";
import { Select } from "panelui-web/select";
import { useState } from "react";
import { useIntlayer } from "react-intlayer";

import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { useLedgerCommitter } from "@/components/dashboard/shell/ledger-committer";
import { merchantOf } from "@/components/dashboard/transactions/entry-form-parts";
import { AccountTile } from "@/components/ledger/tiles";
import { SelectContent } from "@/components/ui/select-content";
import type { Ledger } from "@/lib/dashboard-series-ledger";
import type { LedgerBooks } from "@/lib/ledger-books";
import { recordBooks } from "@/lib/ledger-db";

import { Fact, FlowDialog } from "./fields";
import { useLedgerDb } from "./flows";
import { Glyph } from "./glyph";
import { movePlan, moveTargets } from "./move-entries";

type Account = LedgerBooks["accounts"][number];

export function MoveDialog({ account, onClose }: { account: Account; onClose: () => void }) {
    const { ledger } = useDashboard();
    const db = useLedgerDb();
    const committer = useLedgerCommitter();
    const { flows } = useIntlayer("dashboard-accounts");
    const { form } = useIntlayer("dashboard-transactions");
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
        <FlowDialog label={flows.moveTitle}>
            <Dialog.Body className="gap-3">
                <Field>
                    <Field.Label>{flows.moveFrom}</Field.Label>
                    <Input readOnly value={account.name} />
                </Field>
                <Field>
                    <Field.Label>{flows.moveTo}</Field.Label>
                    <Select
                        items={targets.map((row) => ({ label: row.name, value: row.localId }))}
                        onValueChange={(next) => {
                            setToId(next);
                            setChanged(false);
                        }}
                        value={to ? to.localId : null}
                    >
                        <Select.Trigger icon={<Glyph icon={ArrowDown01Icon} size={16} />}>
                            {to ? <AccountTile account={accountLook(to)} size="sm" /> : null}
                            <Select.Value className="block min-w-0 truncate" placeholder={flows.movePick.value} />
                        </Select.Trigger>
                        <SelectContent>
                            {targets.map((row) => (
                                <Select.Item key={row.localId} value={row.localId}>
                                    {row.name}
                                </Select.Item>
                            ))}
                        </SelectContent>
                    </Select>
                </Field>
                {preview?.kind === "ready" ? (
                    <div>
                        <Fact label={flows.moveCount}>{preview.count}</Fact>
                        {preview.foreign > 0 ? <Fact label={flows.moveForeign}>{preview.foreign}</Fact> : null}
                        {preview.locked > 0 ? <Fact label={flows.moveLocked}>{preview.locked}</Fact> : null}
                        {preview.review > 0 ? <Fact label={flows.moveReview}>{preview.review}</Fact> : null}
                    </div>
                ) : null}
                {changed ? (
                    <p className="text-app-label text-wrap" role="alert">
                        {flows.moveChanged}
                    </p>
                ) : null}
                {note ? <Dialog.Description className="text-wrap">{note}</Dialog.Description> : null}
                {preview?.kind === "ready" && preview.review > 0 ? (
                    <Button
                        className="gap-1.5 self-start"
                        nativeButton={false}
                        onClick={onClose}
                        render={<Link search={{ accounts: account.localId, span: "all" }} to="/transactions" />}
                        size="sm"
                        variant="outline"
                    >
                        {flows.moveOpenTransactions}
                        <Glyph icon={ArrowUpRight01Icon} className="text-muted-foreground" size={16} />
                    </Button>
                ) : null}
            </Dialog.Body>
            <Dialog.Footer>
                <Button onClick={onClose} variant="secondary">
                    {flows.cancel}
                </Button>
                <Button disabled={ready === null} onClick={move}>
                    {flows.moveTitle}
                </Button>
            </Dialog.Footer>
        </FlowDialog>
    );
}
