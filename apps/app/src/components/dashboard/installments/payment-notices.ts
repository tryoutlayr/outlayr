import { useMatch } from "@tanstack/react-router";
import { useIntlayer } from "react-intlayer";
import { toast } from "sonner";

import { useLedgerDb } from "@/components/dashboard/accounts/flows";
import { useDateFormat } from "@/components/dashboard/home/format";
import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { useLedgerCommitter } from "@/components/dashboard/shell/ledger-committer";
import { noticedCommits } from "@/lib/commit-notices";
import { ledgerCommitter } from "@/lib/ledger-committer";
import { useDisplayFormat } from "@/lib/ledger-settings";

import { notices } from "./dialog-fields";
import { useInstallmentFlows } from "./flow-context";
import type { InstallmentFlow } from "./flow-context";
import type { InstallmentView, PlanView } from "./model";

export function usePaymentCommit() {
    const db = useLedgerDb();
    const userId = useMatch({ from: "/_account/_app", select: (match) => match.loaderData?.userId });
    const { ledger, strand } = useDashboard();
    const { notify, current } = useLedgerCommitter(notices);
    const { open, restoreFocus } = useInstallmentFlows();
    const { pay } = useIntlayer("dashboard-installments-dialogs");
    const { money } = useDisplayFormat();
    const date = useDateFormat();
    const noticesFor = ({
        amount,
        applied,
        flow,
        left,
        next,
        view,
    }: {
        amount: number;
        applied: boolean;
        flow: InstallmentFlow;
        left: number;
        next: InstallmentView | null;
        view: PlanView;
    }) => {
        const { name, currency } = view;
        const paid = money(amount, currency);
        const remaining = pay.left({ amount: money(left, currency) }).value;
        let title = applied ? pay.applied({ amount: paid, name }) : pay.saved({ amount: paid, name });
        let detail = remaining;
        if (next) {
            const due =
                next.day < ledger.today
                    ? pay.overdueAmount({ amount: money(next.remaining, currency) })
                    : pay.nextDate({ date: date.day(next.day) });
            detail += ` · ${due.value}`;
        } else {
            title = pay.paidOff({ name });
            detail = `${pay.paid({ amount: paid }).value} · ${remaining}`;
        }
        // Only the failure notice needs a draft-specific action.
        const committer = noticedCommits(ledgerCommitter(db, userId), {
            holdMs: notices.holdMs,
            show: (notice) => {
                if (!notice.failed) {
                    return notify(notice);
                }
                const id = toast.error(notice.text, {
                    action: { label: pay.retry.value, onClick: () => open(flow) },
                    description: `${name} · ${paid}`,
                });
                return () => toast.dismiss(id);
            },
        });
        const copy = {
            text: title.value,
            detail,
            failed: pay.failed.value,
            onUndone: () => {
                toast.success(pay.undone.value, {
                    description: `${name} · ${pay.left({ amount: money(view.left, currency) }).value}`,
                });
                restoreFocus(view.id);
            },
        };
        return { committer, copy, strand };
    };
    return { noticesFor, current };
}
