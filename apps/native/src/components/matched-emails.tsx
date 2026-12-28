import { View } from "react-native";

import type { SavedTransfer } from "@/data/transfers-core";
import { formatAmount } from "@/domain/money";
import { useBankEmailSources } from "@/hooks/use-bank-emails";
import { useLanguage, useTranslation } from "@/i18n/context";

import { Text } from "./text";

/** What the bank emails behind an entry or a transfer said. Empty offline and for older ones. */
export const useEmailSourcesOf = (id: string, isTransfer: boolean) =>
    useBankEmailSources().filter((source) => (isTransfer ? source.transferId : source.entryId) === id);

/** The banks whose emails make up a transfer, and the fee one of them named in its account's currency. */
export function MatchedEmails({ saved }: { saved: SavedTransfer | undefined }) {
    const t = useTranslation();
    const { language } = useLanguage();
    const sources = useEmailSourcesOf(saved?.id ?? "", true);
    if (saved === undefined || sources.length === 0) {
        return null;
    }
    const fee = Math.max(...sources.map((source) => source.fee));
    return (
        <View className="border-separator border-t">
            <Line
                label={t("settings.bankEmails.review.matched")}
                value={[...new Set(sources.map((source) => source.bank))].join(", ")}
            />
            {fee > 0 ? (
                <Line
                    label={t("settings.bankEmails.review.feeIncluded")}
                    value={formatAmount(fee, saved.fromCurrency, true, language)}
                />
            ) : null}
        </View>
    );
}

function Line({ label, value }: { label: string; value: string }) {
    return (
        <View accessible className="border-separator flex-row justify-between gap-3 border-b py-2.5">
            <Text className="text-label text-muted font-sans">{label}</Text>
            <Text className="text-label text-foreground shrink text-right font-sans">{value}</Text>
        </View>
    );
}
