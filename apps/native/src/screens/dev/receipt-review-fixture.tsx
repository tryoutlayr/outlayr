import { buildRateTable } from "@outlayr/money/valuation";
import { ScrollView } from "react-native";

import { useDatabase } from "@/contexts/local-data-context";
import { useGlobalCurrency } from "@/data/app-meta";
import { useNow } from "@/data/use-now";
import { resolveReceipt } from "@/domain/receipt-scan";
import { ReviewSheet } from "@/screens/transaction/scan";
import { usePromptLedger } from "@/screens/transaction/use-prompt-ledger";
import { useColors } from "@/theme/use-colors";

const RATES = buildRateTable([]);

// A review needs a photo and a model reply, so this feeds a cash or card draft through the real resolver.
export function ReceiptReviewFixture({ paid }: { paid: "cash" | "card" }) {
    const db = useDatabase();
    const currency = useGlobalCurrency(db);
    const { context } = usePromptLedger(db, currency);
    const colors = useColors();
    const now = new Date(useNow());
    const receipt = resolveReceipt({
        ...context,
        draft: {
            accountName: null,
            categoryName: null,
            currency,
            currencySource: "printed",
            currencyUnresolved: false,
            date: now.toISOString().slice(0, 10),
            domain: null,
            income: false,
            items: [],
            merchant: "Farmatodo",
            paymentMethod: paid === "cash" ? "EFECTIVO" : "Visa •••• 4242",
            subtotal: null,
            tax: null,
            tip: null,
            total: 44,
        },
        now,
    });
    return (
        <ScrollView contentContainerClassName="pt-safe pb-safe-offset-6 px-4">
            <ReviewSheet
                categoryName={null}
                ledgerCurrency={currency}
                photo={{ height: 0, uri: "", width: 0 }}
                rates={RATES}
                receipt={receipt}
                tint={colors.tint}
            />
        </ScrollView>
    );
}
