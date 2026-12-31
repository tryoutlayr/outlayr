import * as Cause from "effect/Cause";
import { Stack, useLocalSearchParams, useNavigation, useRouter } from "expo-router";
import { HeaderHeightContext } from "expo-router/react-navigation";
import { Button } from "panelui-native/components/button";
import { useContext, useState } from "react";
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
import { notifyFailure } from "@/lib/notify";
import { useHaptics } from "@/lib/use-haptics";
import { SHEET_HEADER_HEIGHT } from "@/navigation/material-chrome";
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
    return (
        <View>
            <SheetHeader title={title} />
            {ANDROID ? null : <Stack.Screen.Title>{title}</Stack.Screen.Title>}
            <CloseToolbar placement="right" />
            <ScrollView
                contentContainerStyle={{ paddingBottom, paddingHorizontal: 16, paddingTop: ANDROID ? 0 : headerHeight }}
                contentInsetAdjustmentBehavior="never"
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
    return overview.kind === "ready" ? overview.overview.accounts : null;
}

export function BankAccountSheet() {
    const { id } = useLocalSearchParams<{ id?: string }>();
    const t = useTranslation();
    const accounts = useOverviewAccounts();
    const found = accounts?.find((account) => account.id === id);
    // An unlinked account leaves the overview before the sheet has closed.
    const [kept, setKept] = useState(found);
    if (found !== undefined && found !== kept) {
        setKept(found);
    }
    if (kept !== undefined) {
        return <AccountDetail account={kept} />;
    }
    return (
        <BankSheet title={t("settings.banks.title")}>
            <InlineFailure message={accounts === null ? null : t("settings.banks.repairMissing")} />
        </BankSheet>
    );
}

export function AccountDetail({ account }: { account: LinkedBankAccount }) {
    const t = useTranslation();
    const db = useDatabase();
    const { language } = useLanguage();
    const { use24Hour } = useDisplaySettings().state;
    const now = useNow();
    const { institution, kind, linkedAt, pulledAt } = account;
    const pulled = pulledAt === null ? t("common.never") : momentInWords(pulledAt, { language, now, t, use24Hour });

    return (
        <BankSheet title={accountTitle(account)}>
            <Repair account={account} />
            <SettingsCard>
                <LinkRow title={t("settings.banks.detail.bank")} value={institution} />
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
            <Unlink account={account} />
        </BankSheet>
    );
}

/** What stopped the account and the one button that brings it back. Nothing while it works. */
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
                {ended ? (
                    <Text className="text-muted text-caption">
                        {t("settings.banks.endedHelp", { bank: institution })}
                    </Text>
                ) : null}
            </View>
            <BankButton
                label={ended ? t("settings.banks.linkAgain", { bank: institution }) : t("settings.banks.signInAgain")}
                onPress={() =>
                    router.replace({
                        params: ended ? { q: institution } : { q: institution, repair: id },
                        pathname: BANK_LINK_ROUTE,
                    })
                }
            />
        </View>
    );
}

function Unlink({ account }: { account: LinkedBankAccount }) {
    const t = useTranslation();
    const router = useRouter();
    const navigation = useNavigation();
    const colors = useColors();
    const haptics = useHaptics();
    const [failed, setFailed] = useState(false);
    const [unlinking, setUnlinking] = useState(false);
    const slow = useLongWait(unlinking);
    const title = accountTitle(account);
    const failure = t("settings.banks.unlink.failed", { account: title });
    const refuse = () => {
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
            onSettled: () => setUnlinking(false),
            onSuccess: (unlinked) => {
                if (!unlinked) {
                    refuse();
                    return;
                }
                haptics("success");
                if (navigation.isFocused()) {
                    router.back();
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
                        setUnlinking(true);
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
    const t = useTranslation();
    const db = useDatabase();
    const router = useRouter();
    const added = new Set(ids.split(","));
    const accounts = (useOverviewAccounts() ?? NO_ACCOUNTS).filter((account) => added.has(account.id));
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
                        leading={<BankLogo institution={account.institution} size={CONNECTION_ROW_LOGO} />}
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

    const retry = () => {
        const { retry: again } = failedLink;
        if (again === null) {
            return;
        }
        failedLink.retry = null;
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
                {failure === "retired" ? null : <BankButton label={t("common.retry")} onPress={retry} />}
                <Button className="rounded-full" fullWidth onPress={() => router.back()} size="lg" variant="secondary">
                    {t("settings.banks.failure.notNow")}
                </Button>
            </View>
        </BankSheet>
    );
}
