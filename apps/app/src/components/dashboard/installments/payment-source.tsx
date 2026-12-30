import BanIcon from "@hugeicons/core-free-icons/BanIcon";
import { HugeiconsIcon } from "@hugeicons/react";
import type { FreePayment } from "@outlayr/money/installment-books";
import { accountLook } from "@outlayr/money/ledger-log";
import { isoDay } from "@outlayr/money/ledger-zone";
import { useIntlayer } from "react-intlayer";

import { accountRows } from "@/components/dashboard/accounts/model";
import type { AccountRow } from "@/components/dashboard/accounts/model";
import { useDateFormat } from "@/components/dashboard/home/format";
import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { AccountTile } from "@/components/ledger/tiles";
import { Field, FieldLabel } from "@/components/ui/field";
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem, SelectSeparator } from "@/components/ui/select";
import { freePlanPayments } from "@/lib/installment-allocations";
import { useDisplayFormat } from "@/lib/ledger-settings";
import { transferAccounts } from "@/lib/transfer-create";

import type { PlanView } from "./model";

export const NONE = "none";
export const PAID = "paid:";

export function useSources(view: PlanView) {
    const { ledger, overview } = useDashboard();
    const open = new Set(transferAccounts(ledger.books).map((row) => row.localId));
    const sources = accountRows(ledger, overview).filter((row) => open.has(row.id) && row.id !== view.account.id);
    return { sources, payments: freePlanPayments(ledger.books, view.id, ledger.now) };
}

const tile = (look: AccountRow["look"] | null) =>
    look ? <AccountTile account={look} size="sm" /> : <HugeiconsIcon icon={BanIcon} size={16} />;

export function SourcePick({
    currency,
    onPick,
    payments,
    sources,
    value,
}: {
    currency: string;
    onPick: (value: string) => void;
    payments: readonly FreePayment[];
    sources: readonly AccountRow[];
    value: string;
}) {
    const { pay } = useIntlayer("dashboard-installments-dialogs");
    const { ledger } = useDashboard();
    const { money } = useDisplayFormat();
    const date = useDateFormat();
    const previous = payments.map((payment) => {
        const account = ledger.books.accounts.find(
            (row) => row.localId === payment.fromAccountId && row.deletedAt === null
        );
        const day = date.day(isoDay(payment.date, ledger.offsetAt(payment.date)));
        const amount = money(payment.free, currency);
        return {
            value: PAID + payment.transferId,
            label: `${day} · ${amount}`,
            name: account ? `${day} · ${account.name}` : day,
            balance: amount,
            look: account ? accountLook(account) : null,
        };
    });
    const options = [
        ...sources.map((source) => ({
            value: source.id,
            label: source.name,
            name: source.name,
            look: source.look,
            balance: money(source.balance, source.currency),
        })),
        { value: NONE, label: pay.none.value, name: pay.none.value, look: null, balance: null },
        ...previous,
    ];
    const selected = options.find((item) => item.value === value);
    const option = (item: (typeof options)[number]) => (
        <SelectItem key={item.value} value={item.value}>
            <span className="flex min-w-0 flex-1 items-center gap-2">
                {tile(item.look)}
                <span className="truncate">{item.name}</span>
                <span className="dash-figure text-app-muted text-app-label ms-auto font-mono">{item.balance}</span>
            </span>
        </SelectItem>
    );
    return (
        <Field className="min-w-0 gap-1.5">
            <FieldLabel>{pay.from}</FieldLabel>
            <Select
                items={options}
                onValueChange={(next) => next !== null && onPick(next)}
                value={value}
                variant="spacious"
            >
                <SelectTrigger aria-label={pay.from.value} className="w-full">
                    <SelectValue>
                        {tile(selected?.look ?? null)}
                        <span className="truncate">{selected?.label}</span>
                    </SelectValue>
                </SelectTrigger>
                <SelectContent>
                    {options.slice(0, sources.length + 1).map(option)}
                    {previous.length ? <SelectSeparator /> : null}
                    {previous.map(option)}
                </SelectContent>
            </Select>
        </Field>
    );
}
