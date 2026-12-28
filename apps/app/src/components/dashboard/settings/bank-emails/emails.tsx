import ArrowRight01Icon from "@hugeicons/core-free-icons/ArrowRight01Icon";
import Mail01Icon from "@hugeicons/core-free-icons/Mail01Icon";
import { HugeiconsIcon } from "@hugeicons/react";
import { knownBank } from "@outlayr/backend/confect/lib/bankEmailSender";
import type { api } from "@outlayr/backend/convex/_generated/api";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import type { FunctionReturnType } from "convex/server";
import type { ReactNode } from "react";
import { useIntlayer } from "react-intlayer";

import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { reviewIdsOf } from "@/components/dashboard/shell/review-count";
import { useEmailNames } from "@/components/dashboard/transactions/use-email-questions";
import { bankEmailRecentQuery, bankEmailSendersQuery } from "@/lib/account-state";
import { senderOf, wasRead } from "@/lib/bank-emails";
import { useDisplayFormat } from "@/lib/ledger-settings";
import { viewTransition } from "@/lib/motion";

import { ListRow, Logo, PAGE, useWhen } from "./parts";

export type Email = FunctionReturnType<typeof api.bankEmail.recent>[number];
export type Sender = FunctionReturnType<typeof api.bankEmail.senders>[number];

const NO_EMAILS: readonly Email[] = [];
const NO_SENDERS: readonly Sender[] = [];

export const useRecentEmails = () => useQuery(bankEmailRecentQuery).data ?? NO_EMAILS;
export const useSenders = () => useQuery(bankEmailSendersQuery).data ?? NO_SENDERS;

/** The banks and allowed senders that wrote, newest first. A forward by hand shows only the user's own address. */
export function seenSenders(recent: readonly Email[], senders: readonly Sender[]) {
    const allowed = new Set(senders.filter(({ status }) => status === "allowed").map(({ sender }) => sender));
    const seen = new Map<string, ReturnType<typeof senderOf>>();
    for (const { sender, status } of recent) {
        if (sender !== null && wasRead(status) && (knownBank(sender) !== null || allowed.has(sender))) {
            const each = senderOf(sender);
            seen.set(each.name, seen.get(each.name) ?? each);
        }
    }
    return [...seen.values()];
}

/** The two emails of one transfer make one row. */
export function foldEmails(emails: readonly Email[], isTransfer: (entryId: string) => boolean) {
    const folded = new Map<string, { count: number; email: Email }>();
    for (const email of emails) {
        const key = email.entryId !== null && isTransfer(email.entryId) ? email.entryId : email.id;
        const known = folded.get(key);
        folded.set(key, { count: (known?.count ?? 0) + 1, email: known?.email ?? email });
    }
    return [...folded.values()];
}

const ROW =
    "hover:bg-app-hover focus-visible:ring-app-tint/25 rounded-app-sm -mx-2 block min-w-0 px-2 outline-none focus-visible:ring-2";

function useEntryFigure() {
    const { ledger } = useDashboard();
    const { money } = useDisplayFormat();
    const { transferName } = useIntlayer("dashboard-ledger");
    const named = useEmailNames();
    const review = reviewIdsOf(ledger);
    const name = (id: string) => ledger.accounts.get(id)?.name ?? "";
    return (entryId: string | null) => {
        const row = ledger.rows.find(({ id }) => id === entryId);
        if (row) {
            return {
                amount: money(row.income ? row.original : -row.original, row.currency),
                note: named(row, ledger.categories.get(row.topId)?.name),
                pending: review.has(row.id),
                transfer: null,
            };
        }
        const move = ledger.transfers.find(({ id }) => id === entryId);
        return move
            ? {
                  amount: money(move.sent, move.sentCurrency),
                  note: "",
                  pending: false,
                  transfer: transferName({ from: name(move.fromId), to: name(move.toId) }).value,
              }
            : null;
    };
}

export function EmailRow({ count = 1, email }: { count?: number; email: Email }) {
    const { pro, status } = useIntlayer("dashboard-bank-emails");
    const senders = useSenders();
    const figure = useEntryFigure()(email.entryId);
    const when = useWhen();
    const from = email.sender === null ? null : senderOf(email.sender);
    const state = email.status === "filed" && figure?.pending ? pro.ready : status[email.status];
    const waiting =
        email.status === "waiting"
            ? senders.find(({ sender, status: answer }) => sender === email.sender && answer === "waiting")
            : undefined;
    const opens = figure !== null || email.status === "held" || email.status === "unverified" || waiting !== undefined;
    const row = (
        <ListRow
            detail={
                <>
                    {count > 1 ? status.oneTransfer({ count }) : state} ·{" "}
                    <span className="font-app-mono tabular-nums">{when(email.receivedAt)}</span>
                </>
            }
            leading={
                from ? (
                    <Logo domain={from.domain} name={from.name} size="logo" />
                ) : (
                    <span className="bg-app-fill text-app-muted rounded-app-md grid size-8.5 shrink-0 place-items-center">
                        <HugeiconsIcon icon={Mail01Icon} size={17} />
                    </span>
                )
            }
            title={figure?.transfer ?? from?.name ?? status.unknownSender}
        >
            {figure ? (
                <span className="font-app-mono ph-no-capture shrink-0 font-medium tabular-nums">{figure.amount}</span>
            ) : null}
            {opens ? <HugeiconsIcon className="text-app-muted size-4.5 shrink-0" icon={ArrowRight01Icon} /> : null}
        </ListRow>
    );
    if (waiting !== undefined) {
        return (
            <Link
                className={ROW}
                search={{ id: waiting.id, view: "sender" }}
                to={PAGE}
                viewTransition={viewTransition("push-left")}
            >
                {row}
            </Link>
        );
    }
    if (email.status === "unverified") {
        return (
            <Link
                className={ROW}
                search={{ id: email.id, view: "email" }}
                to={PAGE}
                viewTransition={viewTransition("push-left")}
            >
                {row}
            </Link>
        );
    }
    if (opens) {
        return <EntryLink className={ROW} email={email} label={row} pending={figure === null || figure.pending} />;
    }
    return row;
}

function EntryLink({
    className,
    email,
    label,
    pending,
}: {
    className?: string;
    email: Email;
    label: ReactNode;
    pending: boolean;
}) {
    return (
        <Link
            className={className}
            search={
                pending
                    ? { entry: email.entryId ?? undefined, span: "all", type: "review" }
                    : { entry: email.entryId ?? undefined }
            }
            to="/transactions"
            viewTransition={viewTransition("dissolve")}
        >
            {label}
        </Link>
    );
}

/** The entry an email became, as Transactions names it. */
export function FiledRow({ email }: { email: Email }) {
    const { status } = useIntlayer("dashboard-bank-emails");
    const figure = useEntryFigure()(email.entryId);
    const when = useWhen();
    const from = email.sender === null ? null : senderOf(email.sender);
    return (
        <EntryLink
            className={ROW}
            email={email}
            label={
                <ListRow
                    detail={
                        <>
                            {from && knownBank(email.sender ?? "") !== null ? `${from.name} · ` : null}
                            <span className="font-app-mono tabular-nums">{when(email.receivedAt)}</span>
                        </>
                    }
                    leading={from ? <Logo domain={from.domain} name={from.name} size="logo" /> : null}
                    title={figure?.transfer ?? (figure?.note || status[email.status])}
                >
                    {figure ? (
                        <span className="font-app-mono ph-no-capture shrink-0 font-medium tabular-nums">
                            {figure.amount}
                        </span>
                    ) : null}
                    <HugeiconsIcon className="text-app-muted size-4.5 shrink-0" icon={ArrowRight01Icon} />
                </ListRow>
            }
            pending={figure === null || figure.pending}
        />
    );
}

export function EmailList({ emails }: { emails: readonly Email[] }) {
    const { ledger } = useDashboard();
    const transfers = new Set(ledger.transfers.map(({ id }) => id));
    return (
        // What follows draws its own rule.
        <div className="flex min-w-0 flex-col [&>:last-child:is([data-list-row])]:border-b-0 [&>:last-child>[data-list-row]]:border-b-0">
            {foldEmails(emails, (id) => transfers.has(id)).map(({ count, email }) => (
                <EmailRow count={count} email={email} key={email.id} />
            ))}
        </div>
    );
}
