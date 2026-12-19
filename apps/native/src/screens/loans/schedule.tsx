import { Stack, useRouter } from "expo-router";
import { HeaderHeightContext } from "expo-router/react-navigation";
import { use, useRef } from "react";
import { Platform, ScrollView, View } from "react-native";
import type { LayoutChangeEvent, ScrollViewInstance } from "react-native";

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
    const headerHeight = use(HeaderHeightContext) ?? 0;
    const scrollRef = useRef<ScrollViewInstance>(null);
    const scrolled = useRef(false);
    const rowOffset = useRef<number | null>(null);
    const rows = [...view.standing.installments].reverse();
    const nextNumber = view.standing.next?.number ?? null;

    const scrollToNext = () => {
        if (scrolled.current || rowOffset.current === null) {
            return;
        }
        scrolled.current = true;
        const top = Platform.OS === "ios" ? headerHeight : 0;
        scrollRef.current?.scrollTo({ animated: false, y: Math.max(0, rowOffset.current - top) });
    };
    const scrollToEnd = () => {
        if (scrolled.current || nextNumber !== null) {
            return;
        }
        scrolled.current = true;
        scrollRef.current?.scrollToEnd({ animated: false });
    };

    return (
        <ScrollView
            className="bg-background"
            contentContainerStyle={{ paddingBottom: 40, paddingHorizontal, paddingTop: 8 }}
            contentInsetAdjustmentBehavior="automatic"
            onContentSizeChange={scrollToEnd}
            ref={scrollRef}
        >
            {rows.map((row, position) => (
                <View
                    key={row.number}
                    onLayout={
                        row.number === nextNumber
                            ? (event: LayoutChangeEvent) => {
                                  rowOffset.current = event.nativeEvent.layout.y;
                                  scrollToNext();
                              }
                            : undefined
                    }
                >
                    <LoanTimelineRow
                        currency={view.account.currency}
                        first={position === 0}
                        installment={row}
                        last={position === rows.length - 1}
                        payment={view.terms.payment}
                        total={view.terms.termMonths}
                        zone={view.zone}
                    />
                </View>
            ))}
        </ScrollView>
    );
}
