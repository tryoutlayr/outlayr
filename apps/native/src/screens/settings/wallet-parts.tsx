import { and, eq, isNull } from "drizzle-orm";
import { View } from "react-native";

import { MonoLabel } from "@/components/mono-label";
import { Text } from "@/components/text";
import { useDisplaySettings } from "@/contexts/display-settings-context";
import { useBankAccounts } from "@/data/accounts";
import { useGlobalCurrency } from "@/data/app-meta";
import { useLiveQuery } from "@/data/live-query";
import type { Database } from "@/db/client";
import { transactions } from "@/db/schema";
import { formatChargeDate, formatTime } from "@/domain/dates";
import { formatAmount } from "@/domain/money";
import { useLanguage, useTranslation } from "@/i18n/context";

export function LastEntry({ db, txId }: { db: Database; txId: string }) {
    const t = useTranslation();
    const { language } = useLanguage();
    const { showCents, use24Hour } = useDisplaySettings().state;
    const ledgerCurrency = useGlobalCurrency(db);
    const accounts = useBankAccounts(db);
    const rows = useLiveQuery(
        transactions,
        () =>
            db
                .select({
                    accountId: transactions.accountId,
                    amount: transactions.amount,
                    currency: transactions.currency,
                    date: transactions.date,
                    note: transactions.note,
                })
                .from(transactions)
                .where(and(eq(transactions.id, txId), isNull(transactions.deletedAt)))
                .limit(1),
        [txId]
    );
    const [row] = rows;
    if (!row) {
        // Deleted, or erased: the next purchase writes a fresh pointer.
        return null;
    }
    const account = accounts.find((candidate) => candidate.id === row.accountId);
    const when = `${formatChargeDate(row.date, undefined, language)} ${formatTime(row.date, use24Hour, language)}`;
    const parts = [row.note, account?.name ?? t("settings.wallet.unattached"), when];

    return (
        <ProofBlock
            detail={parts.filter(Boolean).join(" · ")}
            title={formatAmount(row.amount, row.currency ?? ledgerCurrency, showCents, language)}
        />
    );
}

export function ProofBlock({ title, detail, label }: { detail: string; label?: string; title: string }) {
    const t = useTranslation();
    return (
        <View className="gap-1.5 pt-6">
            <MonoLabel>{label ?? t("settings.wallet.lastSection")}</MonoLabel>
            <Text className="text-foreground text-title tabular-nums">{title}</Text>
            <Text className="text-muted text-subtitle" numberOfLines={2}>
                {detail}
            </Text>
        </View>
    );
}

export function CheckRow({ title, detail }: { detail?: string; title: string }) {
    return (
        <View className="border-border flex-row items-center gap-3 border-b py-3">
            <View className="bg-foreground h-5.5 w-5.5 items-center justify-center rounded-full">
                <Text className="text-background text-eyebrow font-sans-semibold">✓</Text>
            </View>
            <Text className="text-body text-foreground flex-1" numberOfLines={1}>
                {title}
            </Text>
            {detail ? <Text className="text-body text-muted">{detail}</Text> : null}
        </View>
    );
}
