import { Stack, useRouter } from "expo-router";
import { ScrollView, View } from "react-native";

import { ScreenHeader } from "@/components/screen-header";
import { useDatabase } from "@/contexts/local-data-context";
import { useAccounts } from "@/data/accounts";
import type { Account } from "@/data/accounts-core";
import { useLoanState } from "@/data/loans";
import type { LoanView } from "@/data/loans";
import { useNow } from "@/data/use-now";
import type { Database } from "@/db/client";
import { useLeaveWhenGone } from "@/hooks/use-leave-when-gone";
import { useTranslation } from "@/i18n/context";
import { ScreenChrome } from "@/navigation/list-detail";
import { useReadableGutter } from "@/navigation/screen-frame";

import { LoanTimelineRow } from "./loan-detail";

export function LoanScheduleScreen({ id }: { id: string }) {
    const db = useDatabase();
    const router = useRouter();
    const accounts = useAccounts(db);
    const account = accounts.find((row) => row.id === id) ?? null;
    const usable = account !== null && account.loanTermMonths !== null;
    useLeaveWhenGone(!usable, () => router.back());
    if (!usable) {
        return null;
    }
    return <LoanScheduleLoaded account={account} db={db} />;
}

function LoanScheduleLoaded({ account, db }: { account: Account; db: Database }) {
    const nowMs = useNow();
    const t = useTranslation();
    const view = useLoanState(db, account, nowMs);
    return (
        <>
            <ScreenChrome>
                <ScreenHeader title={t("loans.schedule.title")} />
                <Stack.Screen.BackButton displayMode="minimal" />
            </ScreenChrome>
            {view === null ? null : <LoanScheduleBody view={view} />}
        </>
    );
}

function LoanScheduleBody({ view }: { view: LoanView }) {
    const paddingHorizontal = useReadableGutter(20);
    const rows = [...view.standing.installments].reverse();
    return (
        <ScrollView
            className="bg-background"
            contentContainerStyle={{ paddingBottom: 40, paddingHorizontal }}
            contentInsetAdjustmentBehavior="automatic"
        >
            <View className="pt-2">
                {rows.map((row, position) => (
                    <LoanTimelineRow
                        currency={view.account.currency}
                        first={position === 0}
                        installment={row}
                        key={row.number}
                        last={position === rows.length - 1}
                        payment={view.terms.payment}
                        total={view.terms.termMonths}
                        zone={view.zone}
                    />
                ))}
            </View>
        </ScrollView>
    );
}
