import { useOnMount } from "@outlayr/shared/lifecycle";

import type { DebtFlow } from "./flow-context";
import { DeleteDialog, RenameDialog } from "./manage-dialogs";
import { standingOf, takesPayoffPlan } from "./model";
import { NewDebtFlow } from "./new-debt";
import { peopleOf, useDebts } from "./parts";
import { PayDialog, SettleDialog } from "./pay-dialog";
import { PlanDialog } from "./plan-dialog";

/** A flow whose target is gone or is not a person closes itself: the dialog has nothing to ask. */
function Refused({ onClose }: { onClose: () => void }) {
    useOnMount(() => {
        onClose();
    });
    return null;
}

export function DebtDialogs({
    flow,
    onClose,
    onExited,
    onSwitch,
    open = true,
}: {
    flow: DebtFlow;
    onClose: () => void;
    onExited?: () => void;
    onSwitch: (flow: DebtFlow) => void;
    open?: boolean;
}) {
    const { model } = useDebts();
    if (flow.kind === "new") {
        return (
            <NewDebtFlow
                draft={flow.draft}
                key={`${flow.personId ?? "any"}-${flow.verb}-${flow.draft ? "draft" : "fresh"}`}
                onClose={onClose}
                onExited={onExited}
                open={open}
                personId={flow.personId}
                verb={flow.verb}
            />
        );
    }
    // Rename and delete belong to a person: a card or loan is renamed and removed from its account page.
    if (flow.kind === "rename" || flow.kind === "delete") {
        const person = peopleOf(model).find((each) => each.account.id === flow.accountId);
        if (!person) {
            return <Refused onClose={onClose} />;
        }
        return flow.kind === "delete" ? (
            <DeleteDialog
                key={`delete-${person.account.id}`}
                onClose={onClose}
                onExited={onExited}
                open={open}
                row={person}
            />
        ) : (
            <RenameDialog
                key={`rename-${person.account.id}`}
                onClose={onClose}
                onExited={onExited}
                open={open}
                row={person}
            />
        );
    }
    const row = [...peopleOf(model), ...model.cards].find((each) => each.account.id === flow.accountId);
    if (!row) {
        return <Refused onClose={onClose} />;
    }
    switch (flow.kind) {
        case "pay": {
            if (standingOf(row.account.balance, row.account.currency) === "settled") {
                return <Refused onClose={onClose} />;
            }
            return (
                <PayDialog
                    key={`pay-${row.account.id}-${flow.amount ?? "ask"}`}
                    onClose={onClose}
                    onExited={onExited}
                    open={open}
                    row={row}
                    start={flow.amount ?? null}
                />
            );
        }
        case "plan": {
            return takesPayoffPlan(row.account) ? (
                <PlanDialog
                    key={`plan-${row.account.id}`}
                    onClose={onClose}
                    onExited={onExited}
                    open={open}
                    row={row}
                />
            ) : (
                <Refused onClose={onClose} />
            );
        }
        default: {
            return (
                <SettleDialog
                    key={`settle-${row.account.id}`}
                    onClose={onClose}
                    onExited={onExited}
                    onSwitch={onSwitch}
                    open={open}
                    row={row}
                />
            );
        }
    }
}
