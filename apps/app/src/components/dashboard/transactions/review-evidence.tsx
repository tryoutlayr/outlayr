import AlertCircleIcon from "@hugeicons/core-free-icons/AlertCircleIcon";
import Tick02Icon from "@hugeicons/core-free-icons/Tick02Icon";
import { HugeiconsIcon } from "@hugeicons/react";
import { decimalsFor } from "@outlayr/money/currency";
import { parseReceipt } from "@outlayr/money/receipt";
import { roundMoney } from "@outlayr/money/round";
import { Button } from "panelui-web/button";
import { useIntlayer } from "react-intlayer";

import { entryFiles } from "@/lib/entry-record";
import { useRecordBooks } from "@/lib/ledger-db";
import { useDisplayFormat } from "@/lib/ledger-settings";
import { photoSrc } from "@/lib/photo-src";

import { useDateFormat } from "../home/format";
import { ReceiptLines } from "./receipt-card";

export function ReviewEvidence({
    amount,
    currency,
    day,
    entryId,
    dirty,
    merchant,
    receiptText,
}: {
    amount: number;
    currency: string;
    day: string;
    entryId: string;
    dirty: boolean;
    merchant: string;
    receiptText: string | null | undefined;
}) {
    const words = useIntlayer("dashboard-review-desk");
    const { card } = useIntlayer("dashboard-receipt");
    const { money } = useDisplayFormat();
    const date = useDateFormat();
    const books = useRecordBooks();
    const receipt = parseReceipt(receiptText);
    if (receipt === null) {
        return null;
    }
    const imageUrl = photoSrc(entryFiles(books, entryId, receiptText).find((file) => file.receipt)?.key);
    const items = receipt.items.reduce((sum, item) => sum + item.price, 0);
    const total = (receipt.subtotal ?? items) + (receipt.tax ?? 0) + (receipt.tip ?? 0);
    const decimals = decimalsFor(currency);
    const matches = roundMoney(total, decimals) === roundMoney(amount, decimals);
    return (
        <section aria-label={words.receipt.value} className="rounded-app-lg bg-card flex flex-col gap-3 border p-4">
            <div className="flex items-center justify-between gap-3">
                <h3 className="text-app-title min-w-0 truncate font-semibold">{card.of({ merchant })}</h3>
                {imageUrl === undefined ? null : (
                    <Button
                        render={
                            <a
                                aria-label={words.evidence.view.value}
                                href={imageUrl}
                                rel="noopener noreferrer"
                                target="_blank"
                            />
                        }
                        size="sm"
                        variant="outline"
                    >
                        {words.evidence.view}
                    </Button>
                )}
            </div>
            <div className="text-muted-foreground text-app-label flex items-center gap-2 font-mono tabular-nums">
                <span>{date.day(day)}</span>
                <span aria-hidden>·</span>
                <span>{words.evidence.items({ count: String(receipt.items.length) })}</span>
            </div>
            <ReceiptLines currency={currency} receipt={receipt} />
            <div className="border-border text-app-body flex items-center justify-between border-t border-dashed pt-2 font-medium">
                <span>{words.evidence.total}</span>
                <span className="font-mono tabular-nums">{money(total, currency)}</span>
            </div>
            {dirty ? null : (
                <p
                    className={`text-app-label flex items-center gap-1.5 ${matches ? "text-muted-foreground" : "text-app-warn"}`}
                >
                    <HugeiconsIcon icon={matches ? Tick02Icon : AlertCircleIcon} size={14} />
                    {matches ? words.evidence.matches : words.evidence.differs}
                </p>
            )}
        </section>
    );
}
