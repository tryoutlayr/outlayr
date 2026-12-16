import { useIntlayer } from "react-intlayer";

import type { EntryFile } from "@/lib/entry-record";

export function useFileTitle(merchant: string) {
    const { record } = useIntlayer("dashboard-transactions");
    return (file: EntryFile) => {
        if (file.receipt) {
            return record.receiptOf({ merchant }).value;
        }
        return file.attachment.name ?? (file.kind === "pdf" ? "PDF" : record.photo.value);
    };
}

export function useFileSubtitle() {
    const { record } = useIntlayer("dashboard-transactions");
    return (file: EntryFile) => {
        if (file.key === null) {
            return record.waiting.value;
        }
        if (file.receipt) {
            const count = file.receipt.items.length;
            return count === 1 ? record.scannedOne.value : record.scanned({ count }).value;
        }
        return file.kind === "pdf" ? "PDF" : record.photo.value;
    };
}
