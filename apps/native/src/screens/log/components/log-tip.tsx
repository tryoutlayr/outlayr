import type { BottomSheetModal } from "@expo/ui/community/bottom-sheet";
import Calculator01Icon from "@hugeicons-pro/core-stroke-rounded/Calculator01Icon";
import Cancel01Icon from "@hugeicons-pro/core-stroke-rounded/Cancel01Icon";
import Mic01Icon from "@hugeicons-pro/core-stroke-rounded/Mic01Icon";
import Wallet01Icon from "@hugeicons-pro/core-stroke-rounded/Wallet01Icon";
import { HugeiconsIcon } from "@hugeicons/react-native";
import * as Cause from "effect/Cause";
import { useRouter } from "expo-router";
import { useRef, useState } from "react";
import { Platform, Pressable, View } from "react-native";

import { Text } from "@/components/text";
import { DICTATE } from "@/components/use-log-add-button";
import { useAccountBalance, useBankAccounts } from "@/data/accounts";
import type { Account } from "@/data/accounts-core";
import { useMeta } from "@/data/app-meta";
import type { LogTip } from "@/data/app-meta-registry";
import { useEntryUsage } from "@/data/autolog-cap";
import { useLedgerZone } from "@/data/ledger-zone";
import { useFirstWeek } from "@/data/transactions";
import { useNow } from "@/data/use-now";
import { useWalletState } from "@/data/use-wallet-state";
import type { Database } from "@/db/client";
import { dueAutologNudge } from "@/domain/autolog-cap";
import { BALANCES_ACCOUNTS } from "@/domain/balances";
import { FREE_FILLED_PER_MONTH } from "@/domain/pro-limits";
import { useShortOnboarding } from "@/hooks/use-onboarding-arm";
import { useVoiceAvailability } from "@/hooks/use-ori-availability";
import { useProLocked } from "@/hooks/use-pro-locked";
import type { TranslationKey } from "@/i18n/catalog";
import { useTranslation } from "@/i18n/context";
import { useAuthSession } from "@/lib/auth-session";
import { useMirror, useOnMount } from "@/lib/lifecycle";
import { posthog } from "@/lib/posthog";
import { autologOnFrom } from "@/lib/pro-setup-reminder-sync";
import { PRO_SETUP_ROUTE } from "@/lib/pro-setup-routes";
import { usePurchaseListener } from "@/lib/use-purchase-listener";
import { CheckBalanceSheet } from "@/screens/accounts/components/check-balance-sheet";
import { SILENT } from "@/state/atom-command";
import { markTipDoneCommand } from "@/state/short-flow-commands";
import { useAtomAction } from "@/state/use-atom-action";
import { useColors } from "@/theme/use-colors";

import { logTipFor } from "./log-tips";

const shownTips = new Set<LogTip>();

const ACTION = {
    autolog: { icon: Wallet01Icon, label: "log.tip.autolog.action" },
    balance_check: { icon: Calculator01Icon, label: "log.tip.balance_check.action" },
    voice: { icon: Mic01Icon, label: "log.tip.voice.action" },
} as const satisfies Record<LogTip, { icon: typeof Mic01Icon; label: TranslationKey }>;

const TITLE = {
    autolog: "log.tip.autolog.title",
    balance_check: "log.tip.balance_check.title",
    voice: "log.tip.voice.title",
} as const satisfies Record<LogTip, TranslationKey>;

const BODY = {
    autolog: "log.tip.autolog.body",
    balance_check: "log.tip.balance_check.body",
    voice: "log.tip.voice.body",
} as const satisfies Record<LogTip, TranslationKey>;

function useAutologOn(db: Database): boolean {
    const { lastEntry, lastRunAt } = useWalletState(db);
    const notificationTexts = useMeta(db, "notificationTexts");
    const [listener] = usePurchaseListener();
    return autologOnFrom({
        android: Platform.OS === "android",
        lastEntry,
        lastRunAt,
        listener: listener.enabled && listener.allowed.size > 0,
        notificationTexts,
    });
}

// The outer check keeps the tip's reads off the Log for every install outside the short arm.
export function LogTip({ db }: { db: Database }) {
    return useShortOnboarding() ? <ShortArmTip db={db} /> : null;
}

function ShortArmTip({ db }: { db: Database }) {
    const router = useRouter();
    const nowMs = useNow();
    const zone = useLedgerZone(db);
    const canDictate = useVoiceAvailability() === true;
    const locked = useProLocked();
    const startedAt = useMeta(db, "tipsStartedAt");
    const firstDictated = useMeta(db, "tipsFirstDictated");
    const done = useMeta(db, "tipsDone");
    const autologOn = useAutologOn(db);
    const tip = logTipFor({ autologOn, canDictate, done, firstDictated, nowMs, startedAt, zone });

    const firstWeekDismissed = useMeta(db, "firstWeekDismissed");
    const access = useMeta(db, "autologAccess");
    const nudgeDue = dueAutologNudge(useEntryUsage(db).usage, access, useMeta(db, "autologNudge"), nowMs) !== null;
    const { accountId } = useAuthSession();
    const week = useFirstWeek(db, accountId, nowMs, tip !== null && locked && !firstWeekDismissed && !nudgeDue);
    const visibleTip = week === null ? tip : null;

    const mainAccount = useBankAccounts(db)[0] ?? null;
    const [checkRequest, setCheckRequest] = useState(0);
    const acting = useRef<LogTip | null>(null);
    const markDone = useAtomAction(
        markTipDoneCommand,
        { onFailure: (cause) => console.warn("[outlayr] marking the tip done failed", Cause.squash(cause)) },
        SILENT
    );

    useMirror([visibleTip], ([showing]) => {
        if (showing === null || shownTips.has(showing)) {
            return undefined;
        }
        shownTips.add(showing);
        posthog?.capture("tip_shown", { tip: showing });
        return undefined;
    });

    const act = (next: LogTip) => {
        if (acting.current === next) {
            return;
        }
        acting.current = next;
        posthog?.capture("tip_tapped", { tip: next });
        markDone({ db, tip: next });
        if (next === "voice") {
            router.push(DICTATE);
            return;
        }
        if (next === "autolog") {
            router.push(PRO_SETUP_ROUTE.autolog);
            return;
        }
        if (mainAccount === null) {
            router.navigate(BALANCES_ACCOUNTS);
            return;
        }
        setCheckRequest((count) => count + 1);
    };

    const dismiss = (next: LogTip) => {
        if (acting.current === next) {
            return;
        }
        acting.current = next;
        posthog?.capture("tip_dismissed", { tip: next });
        markDone({ db, tip: next });
    };

    return (
        <>
            {visibleTip === null ? null : (
                <TipCard
                    locked={locked}
                    onAction={() => act(visibleTip)}
                    onDismiss={() => dismiss(visibleTip)}
                    tip={visibleTip}
                />
            )}
            {mainAccount !== null && checkRequest > 0 ? (
                <MainAccountBalanceCheck account={mainAccount} db={db} key={mainAccount.id} />
            ) : null}
        </>
    );
}

function TipCard({
    locked,
    onAction,
    onDismiss,
    tip,
}: {
    locked: boolean;
    onAction: () => void;
    onDismiss: () => void;
    tip: LogTip;
}) {
    const t = useTranslation();
    const colors = useColors();
    const action = ACTION[tip];
    return (
        <View className="border-border my-2 border-y">
            <View className="min-h-11 flex-row items-center justify-between gap-3">
                <Text className="text-foreground text-subtitle font-sans-semibold shrink">{t(TITLE[tip])}</Text>
                <Pressable
                    accessibilityLabel={t("common.close")}
                    accessibilityRole="button"
                    className="active:opacity-60"
                    hitSlop={12}
                    onPress={onDismiss}
                >
                    <HugeiconsIcon color={colors.muted} icon={Cancel01Icon} size={16} strokeWidth={2.2} />
                </Pressable>
            </View>
            <Text className="text-muted text-footnote pb-2 leading-snug">{t(BODY[tip])}</Text>
            {locked && (tip === "voice" || tip === "autolog") ? (
                <Text className="text-muted text-footnote pb-2 leading-snug">
                    {t("log.tip.freeLimit", { count: FREE_FILLED_PER_MONTH })}
                </Text>
            ) : null}
            <Pressable
                accessibilityRole="button"
                className="border-border min-h-11 flex-row items-center gap-2 border-t active:opacity-60"
                onPress={onAction}
            >
                <HugeiconsIcon color={colors.foreground} icon={action.icon} size={20} strokeWidth={1.9} />
                <Text className="text-foreground text-subtitle font-sans-semibold shrink">{t(action.label)}</Text>
            </Pressable>
        </View>
    );
}

function MainAccountBalanceCheck({ account, db }: { account: Account; db: Database }) {
    const nowMs = useNow();
    const balance = useAccountBalance(db, account, nowMs);
    const ref = useRef<BottomSheetModal>(null);
    useOnMount(() => {
        ref.current?.present();
    });
    return (
        <CheckBalanceSheet account={account} balance={balance.total} onClose={() => ref.current?.dismiss()} ref={ref} />
    );
}
