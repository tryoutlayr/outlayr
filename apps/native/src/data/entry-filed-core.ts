import type { CardFeeInput } from "@outlayr/money/card-fee";
import { installmentPlanSavedProperties, transactionSavedProperties } from "@outlayr/money/entry-analytics";
import type { InstallmentPlanSaved, TransactionSaved } from "@outlayr/money/entry-analytics";

import type { Database } from "@/db/client";
import { posthog } from "@/lib/posthog";

import { suggestedCardFee } from "./card-fees-core";

interface FiledPurchase {
    account: { currency: string; id: string } | null;
    categoryId: string | null;
    currency: string | null;
    income: boolean;
    merchant: string;
}

export function usualCardFee(db: Database, entry: FiledPurchase): CardFeeInput | null {
    return entry.income ? null : suggestedCardFee(db, entry);
}

interface SavedEntry extends Pick<TransactionSaved, "mode" | "source"> {
    income: boolean;
    inApp?: Required<Pick<TransactionSaved, "has_people" | "has_split" | "is_subscription">>;
}

export function captureEntrySaved(saved: SavedEntry): void {
    const properties = transactionSavedProperties({
        ...saved.inApp,
        mode: saved.mode,
        source: saved.source,
        transaction_type: saved.income ? "income" : "expense",
    });
    if (properties !== null) {
        posthog?.capture("transaction_saved", properties);
    }
}

export function captureInstallmentPlanSaved(saved: InstallmentPlanSaved): void {
    const properties = installmentPlanSavedProperties(saved);
    if (properties !== null) {
        posthog?.capture("installment_plan_saved", properties);
    }
}
