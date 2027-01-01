import { merchantKey } from "@outlayr/money/merchant-key";
import * as Cause from "effect/Cause";
import { Stack, useLocalSearchParams, useNavigation, useRouter } from "expo-router";
import { HeaderHeightContext } from "expo-router/react-navigation";
import { Button } from "panelui-native/components/button";
import { useContext, useRef, useState } from "react";
import type { ReactNode } from "react";
import { Alert, Platform, Pressable, ScrollView, useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { BusyText } from "@/components/busy-text";
import { CloseToolbar } from "@/components/close-toolbar";
import { SHEET_CARD_GAP } from "@/components/currency-picker-sheet";
import { InlineFailure } from "@/components/form/inline-failure";
import { LinkRow } from "@/components/list/list-row";
import { BankLogo } from "@/components/settings/connection-logo";
import { CONNECTION_ROW_LOGO } from "@/components/settings/connection-row";
import { SettingsCard } from "@/components/settings/settings-card";
import { SheetHeader } from "@/components/sheet-header";
import { Text } from "@/components/text";
import { useSheetBottomPadding } from "@/components/use-sheet-insets";
import { useDisplaySettings } from "@/contexts/display-settings-context";
import { useDatabase } from "@/contexts/local-data-context";
import { useNow } from "@/data/use-now";
import { formatSentenceDate } from "@/domain/dates";
import { accountTitle, BANK_LINK_ROUTE } from "@/domain/linked-banks";
import type { LinkedBankAccount } from "@/domain/linked-banks";
import { useBankOverview } from "@/hooks/use-bank-overview";
import { useLongWait } from "@/hooks/use-long-wait";
import { useLanguage, useTranslation } from "@/i18n/context";
import { useOnMount } from "@/lib/lifecycle";
import { notifyFailure } from "@/lib/notify";
import { useHaptics } from "@/lib/use-haptics";
import { SHEET_HEADER_HEIGHT } from "@/navigation/material-chrome";
import { useWaitedOffline } from "@/screens/transaction/use-ori-thread";
import { SILENT } from "@/state/atom-command";
import { unlinkBankCommand } from "@/state/banking-commands";
import { useAtomAction } from "@/state/use-atom-action";
import { useColors } from "@/theme/use-colors";

import { BankButton, BankFilesIntoRow, bankStatusLine, failedLink, isLinkFailure, kindLabel } from "./bank-parts";
import { momentInWords } from "./connections";

const ANDROID = Platform.OS === "android";
const SHEET_BOTTOM = 28;
const NO_ACCOUNTS: readonly LinkedBankAccount[] = [];

/** `fitToContents` measures the body, so nothing here takes `flex-1`. */
function BankSheet({ children, title }: { children: ReactNode; title: string }) {
    const headerHeight = useContext(HeaderHeightContext) ?? 0;
    const paddingBottom = useSheetBottomPadding(SHEET_BOTTOM);
    const { height } = useWindowDimensions();
    const { top } = useSafeAreaInsets();
    const [scrolled, setScrolled] = useState(false);
    return (
        <View>
            <SheetHeader title={title} />
            {/* The body pads for the header itself, so UIKit never sees it at rest and would blur its first line. */}
            {ANDROID ? null : <Stack.Screen options={{ scrollEdgeEffects: { top: scrolled ? "soft" : "hidden" } }} />}
            {ANDROID ? null : <Stack.Screen.Title>{title}</Stack.Screen.Title>}
            <CloseToolbar placement="right" />
            <ScrollView
                contentContainerStyle={{ paddingBottom, paddingHorizontal: 16, paddingTop: ANDROID ? 0 : headerHeight }}
                contentInsetAdjustmentBehavior="never"
                onScroll={(event) => setScrolled(event.nativeEvent.contentOffset.y > 0)}
                showsVerticalScrollIndicator={false}
                style={{ maxHeight: height - top - SHEET_CARD_GAP - (ANDROID ? SHEET_HEADER_HEIGHT : 0) }}
            >
                {children}
            </ScrollView>
        </View>
    );
}

function useOverviewAccounts() {
    const overview = useBankOverview();
    const offline = useWaitedOffline(overview.kind === "loading");
    return {
        accounts: overview.kind === "ready" ? overview.overview.accounts : null,
        failed: offline || overview.kind === "error",
    };
}

export function BankAccountSheet() {
    const { id } = useLocalSearchParams<{ id?: string }>();
    const t = useTranslation();
    const { accounts, failed } = useOverviewAccounts();
    const found = accounts?.find((account) => account.id === id);
    // An unlinked account leaves the overview before the sheet has closed.
    const [kept, setKept] = useState(found);
    if (found !== undefined && found !== kept) {
        setKept(found);
    }
    if (kept !== undefined) {
        return <AccountDetail account={kept} gone={accounts !== null && found === undefined} />;
    }
    const missing = failed ? t("settings.banks.failed") : null;
    return <AccountGone message={accounts === null ? missing : t("settings.banks.detail.gone")} />;
}

function AccountGone({ message }: { message: string | null }) {
    const t = useTranslation();
    return (
        <BankSheet title={t("settings.banks.title")}>
            <InlineFailure message={message} />
        </BankSheet>
    );
}

/** `gone` once the overview no longer lists the account, which this sheet's own unlink brings on too. */
export function AccountDetail({ account, gone = false }: { account: LinkedBankAccount; gone?: boolean }) {
    const t = useTranslation();
    const db = useDatabase();
    const { language } = useLanguage();
    const { use24Hour } = useDisplaySettings().state;
    const now = useNow();
    const [unlinking, setUnlinking] = useState(false);
    const { institution, kind, last4, linkedAt, pulledAt } = account;
    const pulled = pulledAt === null ? t("common.never") : momentInWords(pulledAt, { language, now, t, use24Hour });
    if (gone && !unlinking) {
        return <AccountGone message={t("settings.banks.detail.gone")} />;
    }

    return (
        <BankSheet title={accountTitle(account)}>
            <Repair account={account} />
            <SettingsCard>
                <LinkRow
                    title={t("settings.banks.detail.bank")}
                    // Large text can cut the last four off the sheet's title.
                    value={accountTitle({ last4, name: institution })}
                />
                <LinkRow title={t("settings.banks.detail.kind")} value={kindLabel(t, kind)} />
                <BankFilesIntoRow account={account} db={db} />
                <LinkRow
                    title={t("settings.banks.detail.linked")}
                    value={formatSentenceDate(new Date(linkedAt), language)}
                />
                <LinkRow
                    title={t("settings.banks.detail.lastPulled")}
                    value={pulled.charAt(0).toLocaleUpperCase(language) + pulled.slice(1)}
                />
            </SettingsCard>
            <Unlink account={account} onUnlinking={setUnlinking} unlinking={unlinking} />
        </BankSheet>
    );
}

/** What stopped the account, and the sign-in that brings it back when one can. Nothing while it works. */
function Repair({ account }: { account: LinkedBankAccount }) {
    const t = useTranslation();
    const router = useRouter();
    const { language } = useLanguage();
    const status = bankStatusLine(t, account, language);
    if (status === null) {
        return null;
    }
    const { id, institution } = account;
    const ended = account.status === "disconnected";
    return (
        <View className="gap-4 px-1 pb-5">
            <View className="gap-1">
                <Text className="text-foreground text-subtitle font-sans-semibold">{status}</Text>
                {ended ? <Text className="text-muted text-caption">{t("settings.banks.endedHelp")}</Text> : null}
            </View>
            {ended ? null : (
                <BankButton
                    label={t("settings.banks.signInAgain")}
                    onPress={() =>
                        router.replace({ params: { q: institution, repair: id }, pathname: BANK_LINK_ROUTE })
                    }
                />
            )}
        </View>
    );
}

function Unlink({
    account,
    onUnlinking,
    unlinking,
}: {
    account: LinkedBankAccount;
    onUnlinking: (unlinking: boolean) => void;
    unlinking: boolean;
}) {
    const t = useTranslation();
    const router = useRouter();
    const navigation = useNavigation();
    const colors = useColors();
    const haptics = useHaptics();
    const [failed, setFailed] = useState(false);
    const slow = useLongWait(unlinking);
    const title = accountTitle(account);
    const failure = t("settings.banks.unlink.failed", { account: title });
    const refuse = () => {
        onUnlinking(false);
        haptics("error");
        // A toast would come up behind the sheet.
        if (navigation.isFocused()) {
            setFailed(true);
        } else {
            notifyFailure({ title: failure });
        }
    };
    const unlink = useAtomAction(
        unlinkBankCommand,
        {
            onFailure: (cause) => {
                console.warn("[outlayr] bank unlink failed", Cause.pretty(cause));
                refuse();
            },
            onSuccess: (unlinked) => {
                if (!unlinked) {
                    refuse();
                    return;
                }
                haptics("success");
                // Still unlinking while it closes, so the sheet does not change on its way out.
                if (navigation.isFocused()) {
                    router.back();
                } else {
                    onUnlinking(false);
                }
            },
        },
        SILENT
    );

    const confirm = () =>
        Alert.alert(
            t("settings.banks.unlink.confirmTitle", { account: title }),
            t("settings.banks.unlink.confirmBody"),
            [
                { style: "cancel", text: t("common.cancel") },
                {
                    onPress: () => {
                        setFailed(false);
                        onUnlinking(true);
                        unlink({ id: account.id });
                    },
                    style: "destructive",
                    text: t("settings.banks.unlink.action"),
                },
            ]
        );

    return (
        <>
            <Stack.Screen options={{ gestureEnabled: !unlinking }} />
            <InlineFailure message={failed ? failure : null} />
            <Pressable
                accessibilityRole="button"
                className="min-h-12 items-center justify-center active:opacity-60"
                disabled={unlinking}
                onPress={confirm}
            >
                {slow ? (
                    <BusyText className="text-subtitle font-sans-semibold" color={colors.danger}>
                        {t("settings.banks.unlink.busy")}
                    </BusyText>
                ) : (
                    <Text className="text-danger text-subtitle font-sans-semibold">{t("settings.banks.unlink")}</Text>
                )}
            </Pressable>
        </>
    );
}

/** The accounts a link just added, each with the ledger account its entries go into. */
export function BankLinkedSheet() {
    const { ids = "" } = useLocalSearchParams<{ ids?: string }>();
    const added = new Set(ids.split(","));
    const { accounts } = useOverviewAccounts();
    return <LinkedAccounts accounts={(accounts ?? NO_ACCOUNTS).filter(({ id }) => added.has(id))} />;
}

export function LinkedAccounts({ accounts }: { accounts: readonly LinkedBankAccount[] }) {
    const t = useTranslation();
    const db = useDatabase();
    const router = useRouter();
    const bank = accounts[0]?.institution;

    return (
        <BankSheet title={bank === undefined ? t("settings.banks.title") : t("settings.banks.result.title", { bank })}>
            <SettingsCard footer={t("settings.banks.result.skip")}>
                {accounts.map((account) => (
                    <BankFilesIntoRow
                        account={account}
                        db={db}
                        detail={kindLabel(t, account.kind)}
                        key={account.id}
                        leading={<BankLogo institution={merchantKey(account.institution)} size={CONNECTION_ROW_LOGO} />}
                        title={accountTitle(account)}
                    />
                ))}
            </SettingsCard>
            <View className="pt-2">
                <BankButton label={t("common.done")} onPress={() => router.back()} />
            </View>
        </BankSheet>
    );
}

export function BankFailedSheet() {
    const { reason } = useLocalSearchParams<{ reason?: string }>();
    const t = useTranslation();
    const router = useRouter();
    const failure = isLinkFailure(reason) ? reason : "failed";

    // Taken once, so a sheet opened later never retries a link the user gave up on.
    const [again] = useState(() => failedLink.retry);
    const retried = useRef(false);
    useOnMount(() => {
        failedLink.retry = null;
        return undefined;
    });

    const retry = () => {
        if (again === null || retried.current) {
            return;
        }
        retried.current = true;
        router.back();
        again();
    };

    return (
        <BankSheet
            title={t(
                failure === "unrepaired" ? "settings.banks.failure.unrepairedTitle" : "settings.banks.failure.title"
            )}
        >
            <Text className="text-foreground text-subtitle px-1 pb-5">{t(`settings.banks.failure.${failure}`)}</Text>
            <View className="gap-2.5">
                {failure === "retired" || again === null ? null : (
                    <BankButton label={t("common.retry")} onPress={retry} />
                )}
                <Button className="rounded-full" fullWidth onPress={() => router.back()} size="lg" variant="secondary">
                    {t("settings.banks.failure.notNow")}
                </Button>
            </View>
        </BankSheet>
    );
}
