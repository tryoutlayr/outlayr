import { ScrollView, View } from "react-native";

import { InlineFailure } from "@/components/form/inline-failure";
import { ChoiceRow } from "@/components/list/list-row";
import { MonoLabel } from "@/components/mono-label";
import { SaveBar } from "@/components/save-bar";
import { SheetHeader } from "@/components/sheet-header";
import { Text } from "@/components/text";
import { useDatabase } from "@/contexts/local-data-context";
import type { Account } from "@/data/accounts-core";
import { useLedgerZone } from "@/data/ledger-zone";
import { formatSentenceDate } from "@/domain/dates";
import { orderName } from "@/domain/order-name";
import { useLanguage, useTranslation } from "@/i18n/context";

import { useApplyEntry, useApplyPayment } from "./use-apply-payment";

export function ApplyPayment({ accountId }: { accountId: string }) {
    const account = useApplyEntry(accountId);
    return account === null ? null : <ApplyForm account={account} />;
}

function ApplyForm({ account }: { account: Account }) {
    const zone = useLedgerZone(useDatabase());
    const t = useTranslation();
    const { language } = useLanguage();
    const form = useApplyPayment(account);
    if (form === null) {
        return null;
    }
    const { amount, busy, checked, confirm, cuotas, failure, money, summary, toggle, totalFree } = form;

    return (
        <View className="bg-m3-surface-container-low flex-1">
            <SheetHeader title={t("installments.apply.title")} />
            <ScrollView className="flex-1" contentContainerClassName="px-4 pb-4">
                <View className="gap-4">
                    <View className="flex-row items-center gap-3 py-3.5">
                        <Text className="text-body text-m3-on-surface flex-1">{summary}</Text>
                        <Text className="text-body text-m3-on-surface-variant" numberOfLines={1}>
                            {money(totalFree)}
                        </Text>
                    </View>
                    <View>
                        <MonoLabel accessibilityRole="header" className="pb-1.5">
                            {t("installments.apply.cuotas")}
                        </MonoLabel>
                        <View className="border-border border-t">
                            {cuotas.map((cuota) => (
                                <ChoiceRow
                                    detail={`${t("installments.cuota", {
                                        count: cuota.installmentsTotal,
                                        index: cuota.sequence,
                                    })} · ${formatSentenceDate(cuota.dueDate, language, zone)}`}
                                    key={cuota.installmentId}
                                    label={orderName(t, cuota.purchase)}
                                    onPress={() => toggle(cuota.installmentId)}
                                    selected={checked.has(cuota.installmentId)}
                                    value={money(cuota.remaining)}
                                />
                            ))}
                        </View>
                    </View>
                    <Text className="text-body text-m3-on-surface-variant">
                        {t("installments.apply.applied", { amount: money(amount), total: money(totalFree) })}
                    </Text>
                </View>
            </ScrollView>
            <View className="px-4">
                <InlineFailure message={failure} />
            </View>
            <SaveBar
                busy={busy}
                disabled={busy || amount <= 0}
                label={t("installments.apply.cta", { amount: money(amount) })}
                onPress={confirm}
            />
        </View>
    );
}
