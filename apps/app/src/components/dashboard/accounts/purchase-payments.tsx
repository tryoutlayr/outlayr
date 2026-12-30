import type { FreePayment } from "@outlayr/money/installment-books";
import { isoDay } from "@outlayr/money/ledger-zone";
import { useIntlayer } from "react-intlayer";

import { useDateFormat } from "@/components/dashboard/home/format";
import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { Checkbox } from "@/components/ui/checkbox";
import { useDisplayFormat } from "@/lib/ledger-settings";

/** Payments the ledger already has on the card: a checked one pays the plan, so it is not written a second time. */
export function PurchasePayments({
    covered,
    currency,
    onPick,
    payments,
    picked,
}: {
    /** The checked ones already add up to everything paid. */
    covered: boolean;
    currency: string;
    onPick: (transferIds: string[]) => void;
    payments: readonly FreePayment[];
    picked: readonly string[];
}) {
    const { payments: label } = useIntlayer("dashboard-purchase");
    const { ledger } = useDashboard();
    const { money } = useDisplayFormat();
    const date = useDateFormat();
    return (
        <fieldset className="flex min-w-0 flex-col gap-1.5">
            <legend className="text-app-label text-app-ink mb-1.5 font-medium">{label}</legend>
            <div className="flex max-h-40 min-w-0 flex-col overflow-y-auto">
                {payments.map(({ date: paidAt, free, fromAccountId, transferId }) => {
                    const checked = picked.includes(transferId);
                    return (
                        <label
                            className="app-purchase-row border-app-rule text-app-label text-app-ink flex min-h-9 flex-none items-center gap-2.5 border-b last:border-b-0"
                            key={transferId}
                        >
                            <Checkbox
                                checked={checked}
                                disabled={covered && !checked}
                                onCheckedChange={(next) =>
                                    onPick(next ? [...picked, transferId] : picked.filter((one) => one !== transferId))
                                }
                                size="sm"
                            />
                            <span className="font-mono tabular-nums">
                                {date.day(isoDay(paidAt, ledger.offsetAt(paidAt)))}
                            </span>
                            <span className="min-w-0 flex-1 truncate">{ledger.accounts.get(fromAccountId)?.name}</span>
                            <span className="font-mono tabular-nums">{money(free, currency)}</span>
                        </label>
                    );
                })}
            </div>
        </fieldset>
    );
}
