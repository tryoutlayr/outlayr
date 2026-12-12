import { useIntlayer } from "react-intlayer";

import { useDisplayFormat } from "@/lib/ledger-settings";

export function TransferImpact({ currency, fee }: { currency: string; fee: number }) {
    const { feeImpact } = useIntlayer("dashboard-transaction-actions");
    const { money } = useDisplayFormat();
    if (fee <= 0) {
        return null;
    }
    return (
        <div className="text-app-label flex flex-wrap justify-between gap-2 border-t py-3">
            <span>{feeImpact}</span>
            <span className="text-app-spend font-mono tabular-nums">{money(-fee, currency, "always")}</span>
        </div>
    );
}
