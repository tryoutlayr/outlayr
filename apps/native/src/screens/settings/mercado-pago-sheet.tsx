import ArrowDownLeft01Icon from "@hugeicons-pro/core-stroke-rounded/ArrowDownLeft01Icon";
import ArrowTurnBackwardIcon from "@hugeicons-pro/core-stroke-rounded/ArrowTurnBackwardIcon";
import Clock01Icon from "@hugeicons-pro/core-stroke-rounded/Clock01Icon";
import CreditCardIcon from "@hugeicons-pro/core-stroke-rounded/CreditCardIcon";
import Link01Icon from "@hugeicons-pro/core-stroke-rounded/Link01Icon";
import LockIcon from "@hugeicons-pro/core-stroke-rounded/LockIcon";
import QrCode01Icon from "@hugeicons-pro/core-stroke-rounded/QrCode01Icon";
import ReceiptIcon from "@hugeicons-pro/core-stroke-rounded/ReceiptIcon";
import SentIcon from "@hugeicons-pro/core-stroke-rounded/SentIcon";
import ShoppingCart01Icon from "@hugeicons-pro/core-stroke-rounded/ShoppingCart01Icon";
import { HugeiconsIcon } from "@hugeicons/react-native";
import type { IconSvgElement } from "@hugeicons/react-native";
import { Stack, useRouter } from "expo-router";
import { HeaderHeightContext } from "expo-router/react-navigation";
import { Button } from "panelui-native/components/button";
import { use, useState } from "react";
import type { ReactNode } from "react";
import { Alert, Platform, ScrollView, useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { AmountsHiddenContext, RowAmount } from "@/components/amount-text";
import { BusyText } from "@/components/busy-text";
import { CloseToolbar } from "@/components/close-toolbar";
import { CompactRowsContext } from "@/components/compact-rows";
import { SHEET_CARD_GAP } from "@/components/currency-picker-sheet";
import { InlineFailure } from "@/components/form/inline-failure";
import { SettingsSection } from "@/components/list/list-row";
import { MercadoPagoMark } from "@/components/mercado-pago-mark";
import { OutlayrMark } from "@/components/outlayr-mark";
import { SheetHeader } from "@/components/sheet-header";
import { Text } from "@/components/text";
import { cn } from "@/components/tw";
import { useSheetBottomPadding } from "@/components/use-sheet-insets";
import { useDisplaySettings, useSetting } from "@/contexts/display-settings-context";
import { useDatabase } from "@/contexts/local-data-context";
import { useNow } from "@/data/use-now";
import { useSyncStatus } from "@/data/use-sync-status";
import { formatSentenceDate, formatTime } from "@/domain/dates";
import { LARGEST_STANDARD_FONT_SCALE, useAccessibilityTextSize } from "@/hooks/use-accessibility-text-size";
import { useLongWait } from "@/hooks/use-long-wait";
import type { MercadoPagoEntry, MercadoPagoLink } from "@/hooks/use-mercado-pago";
import { useMercadoPagoState } from "@/hooks/use-mercado-pago";
import { useOpenPersonal } from "@/hooks/use-open-personal";
import { useOpenPaywall } from "@/hooks/use-pro-gate";
import type { TranslationKey } from "@/i18n/catalog";
import { useLanguage, useTranslation } from "@/i18n/context";
import type { TranslateFn } from "@/i18n/context";
import type { Language } from "@/i18n/languages";
import { activeProfileId } from "@/lib/active-profile";
import type { MercadoPagoFailureReason } from "@/lib/mercado-pago-link";
import { useHaptics } from "@/lib/use-haptics";
import { SHEET_HEADER_HEIGHT } from "@/navigation/material-chrome";
import { SILENT } from "@/state/atom-command";
import { connectMercadoPagoCommand, disconnectMercadoPagoCommand } from "@/state/mercado-pago-commands";
import { useAtomAction } from "@/state/use-atom-action";
import { useColors } from "@/theme/use-colors";

const KIND_ICON = {
    card: ShoppingCart01Icon,
    other: ReceiptIcon,
    qr: QrCode01Icon,
    received: ArrowDownLeft01Icon,
    refund: ArrowTurnBackwardIcon,
    sent: SentIcon,
} as const satisfies Record<MercadoPagoEntry["kind"], IconSvgElement>;

const SHEET_BOTTOM = 28;

function MercadoPagoHeaderTitle() {
    const t = useTranslation();
    const colors = useColors();
    return (
        <View className="flex-row items-center gap-1.5">
            <View className="bg-foreground items-center justify-center rounded-full" style={{ height: 28, width: 28 }}>
                <OutlayrMark color={colors.background} size={20} />
            </View>
            <HugeiconsIcon color={colors.muted} icon={Link01Icon} size={15} strokeWidth={2} />
            <MercadoPagoMark size={26} />
            <Text
                className="text-foreground font-sans-semibold text-headline ml-1"
                maxFontSizeMultiplier={LARGEST_STANDARD_FONT_SCALE}
                numberOfLines={1}
            >
                {t("settings.mercadoPago.title")}
            </Text>
        </View>
    );
}

const renderHeaderTitle = () => <MercadoPagoHeaderTitle />;

// No background of its own: `fitToContents` leaves the bottom inset to the sheet, and a second color would show there.
function SheetFrame({ children }: { children: ReactNode }) {
    const t = useTranslation();
    const headerHeight = use(HeaderHeightContext) ?? 0;
    const sheetBottom = useSheetBottomPadding(SHEET_BOTTOM);
    const { height } = useWindowDimensions();
    const insets = useSafeAreaInsets();
    const android = Platform.OS === "android";
    return (
        <View>
            <SheetHeader title={t("settings.mercadoPago.title")}>
                {android ? (
                    <View className="mr-3">
                        <MercadoPagoMark size={28} />
                    </View>
                ) : null}
            </SheetHeader>
            <CloseToolbar placement="right" />
            <ScrollView
                contentContainerStyle={{
                    paddingBottom: sheetBottom,
                    paddingHorizontal: 20,
                    paddingTop: android ? 0 : headerHeight,
                }}
                contentInsetAdjustmentBehavior="never"
                showsVerticalScrollIndicator={false}
                style={{
                    maxHeight: height - insets.top - SHEET_CARD_GAP - (android ? SHEET_HEADER_HEIGHT : 0),
                }}
            >
                {children}
            </ScrollView>
        </View>
    );
}

function failureKey(reason: MercadoPagoFailureReason): TranslationKey {
    return `settings.mercadoPago.error.${reason}`;
}

function InfoRow({ body, icon, title }: { body: string; icon: IconSvgElement; title: string }) {
    const colors = useColors();
    return (
        <View className="border-border flex-row gap-3 border-b py-3.5">
            <View className="pt-0.5">
                <HugeiconsIcon color={colors.foreground} icon={icon} size={20} strokeWidth={1.8} />
            </View>
            <View className="flex-1 gap-0.5">
                <Text className="text-foreground font-sans-semibold text-body">{title}</Text>
                <Text className="text-muted text-subtitle leading-snug">{body}</Text>
            </View>
        </View>
    );
}

type ConnectGate = "personal" | "pro" | "sync";

const GATE_COPY: Record<ConnectGate, { action: TranslationKey; note: TranslationKey }> = {
    personal: { action: "settings.banks.gate.personal.action", note: "settings.mercadoPago.needsPersonal" },
    pro: { action: "settings.mercadoPago.pro", note: "settings.mercadoPago.requiresPro" },
    sync: { action: "settings.banks.gate.sync.action", note: "settings.bankEmails.needsSync" },
};

// The server files into the synced Personal ledger. On one that never synced, the import would wait forever.
function useConnectGate(allowed: boolean): ConnectGate | null {
    const syncOn = useSyncStatus(useDatabase()).enabled;
    if (!allowed) {
        return "pro";
    }
    if (activeProfileId() !== undefined) {
        return "personal";
    }
    return syncOn ? null : "sync";
}

function useConnect(allowed: boolean) {
    const router = useRouter();
    const openPaywall = useOpenPaywall();
    const { openPersonal, switching } = useOpenPersonal();
    const gate = useConnectGate(allowed);
    const haptics = useHaptics();
    const [busy, setBusy] = useState(false);
    const [failure, setFailure] = useState<TranslationKey | null>(null);
    const connect = useAtomAction(
        connectMercadoPagoCommand,
        {
            onFailure: () => {
                haptics("error");
                setFailure("settings.mercadoPago.error.failed");
            },
            onSettled: () => setBusy(false),
            onSuccess: (outcome) => {
                if (outcome.kind === "linked") {
                    haptics("success");
                    return;
                }
                if (outcome.kind === "canceled") {
                    return;
                }
                haptics("error");
                setFailure(failureKey(outcome.reason));
                if (outcome.reason === "proRequired") {
                    openPaywall("mercado_pago");
                }
            },
        },
        SILENT
    );
    const press = () => {
        switch (gate) {
            case "pro": {
                openPaywall("mercado_pago");
                return;
            }
            case "personal": {
                openPersonal();
                return;
            }
            case "sync": {
                router.replace("/settings/sync");
                return;
            }
            default: {
                setFailure(null);
                setBusy(true);
                connect(undefined);
            }
        }
    };
    return { busy, disabled: busy || switching, failure, gate, press };
}

function ConnectView({ allowed }: { allowed: boolean }) {
    const t = useTranslation();
    const colors = useColors();
    const { busy, disabled, failure, gate, press } = useConnect(allowed);
    const slow = useLongWait(busy);
    const label = t(gate === null ? "settings.mercadoPago.connect" : GATE_COPY[gate].action);

    return (
        <View>
            <View className="border-border ios:border-t">
                <InfoRow
                    body={t("settings.mercadoPago.payments.body")}
                    icon={CreditCardIcon}
                    title={t("settings.mercadoPago.payments.title")}
                />
                <InfoRow
                    body={t("settings.mercadoPago.autolog.body")}
                    icon={Clock01Icon}
                    title={t("settings.hub.autolog")}
                />
                <InfoRow
                    body={t("settings.mercadoPago.signin.body")}
                    icon={LockIcon}
                    title={t("settings.mercadoPago.signin.title")}
                />
            </View>
            <View className="gap-3 pt-5">
                <Button
                    className="rounded-full"
                    disabled={disabled}
                    fullWidth
                    onPress={press}
                    size="lg"
                    variant="primary"
                >
                    {slow ? (
                        <BusyText className="text-body font-sans-semibold" color={colors.primaryForeground}>
                            {t("settings.mercadoPago.connecting")}
                        </BusyText>
                    ) : (
                        label
                    )}
                </Button>
                <Text className="text-muted text-subtitle text-center">
                    {t(gate === null ? "settings.mercadoPago.requiresPro" : GATE_COPY[gate].note)}
                </Text>
                <InlineFailure message={failure ? t(failure) : null} />
            </View>
        </View>
    );
}

function entryWhen(date: Date, nowMs: number, use24Hour: boolean, language: Language, t: TranslateFn): string {
    const now = new Date(nowMs);
    if (date.toDateString() === now.toDateString()) {
        return formatTime(date, use24Hour, language);
    }
    const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
    if (date.toDateString() === yesterday.toDateString()) {
        return t("common.yesterday");
    }
    return formatSentenceDate(date, language);
}

function syncWhen(at: number, nowMs: number, use24Hour: boolean, language: Language, t: TranslateFn): string {
    const date = new Date(at);
    const now = new Date(nowMs);
    const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
    let day: string;
    if (date.toDateString() === now.toDateString()) {
        day = t("common.today");
    } else if (date.toDateString() === yesterday.toDateString()) {
        day = t("common.yesterday");
    } else {
        day = formatSentenceDate(date, language);
    }
    return `${day}, ${formatTime(date, use24Hour, language)}`;
}

function EntryRow({
    entry,
    nowMs,
    showCents,
    use24Hour,
}: {
    entry: MercadoPagoEntry;
    nowMs: number;
    showCents: boolean;
    use24Hour: boolean;
}) {
    const t = useTranslation();
    const colors = useColors();
    const { language } = useLanguage();
    const stacked = useAccessibilityTextSize();
    const amount = (
        <RowAmount
            amount={entry.amount}
            code={entry.currency}
            income={entry.income}
            isFuture={false}
            showCents={showCents}
        />
    );
    const when = entryWhen(new Date(entry.date), nowMs, use24Hour, language, t);
    const name = entry.name.trim() === "" ? t("settings.mercadoPago.title") : entry.name;
    return (
        <View className="border-border flex-row items-center gap-3 border-b py-3">
            <View className="w-5 items-center">
                <HugeiconsIcon color={colors.foreground} icon={KIND_ICON[entry.kind]} size={20} strokeWidth={1.8} />
            </View>
            <View className="flex-1 gap-0.5">
                <Text className="text-foreground text-body" numberOfLines={stacked ? undefined : 1}>
                    {name}
                </Text>
                <Text className="text-muted text-subtitle" numberOfLines={stacked ? undefined : 1}>
                    {`${t(`settings.mercadoPago.kind.${entry.kind}`)} · ${when}`}
                </Text>
                {stacked ? <View className="items-start">{amount}</View> : null}
            </View>
            {stacked ? null : amount}
        </View>
    );
}

function LinkedView({ allowed, link }: { allowed: boolean; link: MercadoPagoLink }) {
    const t = useTranslation();
    const colors = useColors();
    const { language } = useLanguage();
    const { showCents, use24Hour } = useDisplaySettings().state;
    const hidden = useSetting("hideAmounts");
    const nowMs = useNow();
    const haptics = useHaptics();
    const stacked = useAccessibilityTextSize();
    const reconnect = useConnect(allowed);
    const [disconnecting, setDisconnecting] = useState(false);
    const [disconnectFailure, setDisconnectFailure] = useState<TranslationKey | null>(null);
    const busy = reconnect.disabled || disconnecting;
    const slowReconnect = useLongWait(reconnect.busy);
    const slowDisconnect = useLongWait(disconnecting);

    const disconnect = useAtomAction(
        disconnectMercadoPagoCommand,
        {
            onFailure: () => {
                haptics("error");
                setDisconnectFailure("settings.mercadoPago.disconnectFailed");
            },
            onSettled: () => setDisconnecting(false),
            onSuccess: (outcome) => {
                if (outcome.kind === "disconnected") {
                    haptics("success");
                    setDisconnectFailure(null);
                    return;
                }
                haptics("error");
                setDisconnectFailure(
                    outcome.reason === "failed" ? "settings.mercadoPago.disconnectFailed" : failureKey(outcome.reason)
                );
            },
        },
        SILENT
    );

    const confirmDisconnect = () => {
        Alert.alert(t("settings.mercadoPago.disconnectTitle"), t("settings.mercadoPago.disconnectBody"), [
            { style: "cancel", text: t("common.cancel") },
            {
                onPress: () => {
                    setDisconnectFailure(null);
                    setDisconnecting(true);
                    disconnect(undefined);
                },
                style: "destructive",
                text: t("settings.mercadoPago.disconnectConfirm"),
            },
        ]);
    };

    const { account } = link;
    const accountName = account?.name ?? null;
    const accountEmail = account?.email ?? null;
    const accountTitle = accountName ?? accountEmail ?? t("settings.mercadoPago.title");
    const accountDetail = accountName !== null && accountEmail !== null ? accountEmail : null;
    const reconnectLabel = t(
        reconnect.gate === null ? "settings.mercadoPago.reconnectAction" : GATE_COPY[reconnect.gate].action
    );

    return (
        <View>
            <View className="border-border ios:border-t">
                <View
                    className={cn("border-border border-b py-3.5", stacked ? "gap-0.5" : "flex-row items-start gap-3")}
                >
                    <View className={cn("gap-0.5", !stacked && "flex-1")}>
                        <Text
                            className="text-foreground font-sans-semibold text-body"
                            numberOfLines={stacked ? undefined : 1}
                        >
                            {accountTitle}
                        </Text>
                        {accountDetail === null ? null : (
                            <Text className="text-muted text-subtitle" numberOfLines={stacked ? undefined : 1}>
                                {accountDetail}
                            </Text>
                        )}
                    </View>
                    {link.status === "reconnect" ? null : (
                        <Text className="text-income font-sans-medium text-subtitle">
                            {t("settings.hub.connected")}
                        </Text>
                    )}
                </View>
                <View className="border-border flex-row flex-wrap items-center justify-between gap-x-3 border-b py-3.5">
                    <Text className="text-foreground text-body">{t("settings.mercadoPago.lastSync")}</Text>
                    <Text className="text-muted text-body">
                        {link.syncedAt === null
                            ? t("common.never")
                            : syncWhen(link.syncedAt, nowMs, use24Hour, language, t)}
                    </Text>
                </View>
            </View>

            {link.status === "importing" ? (
                <View className="gap-1.5 pt-6">
                    <Text accessibilityRole="header" className="text-foreground font-sans-bold text-title">
                        {t("settings.mercadoPago.importing.title")}
                    </Text>
                    <Text className="text-muted text-subtitle leading-snug">
                        {t("settings.mercadoPago.importing.body", { count: link.imported })}
                    </Text>
                </View>
            ) : null}

            {link.status === "reconnect" ? (
                <View className="gap-3 pt-6">
                    <View className="gap-1.5">
                        <Text accessibilityRole="header" className="text-foreground font-sans-bold text-title">
                            {t("settings.mercadoPago.expired.title")}
                        </Text>
                        <Text className="text-muted text-subtitle leading-snug">
                            {t("settings.mercadoPago.expired.body")}
                        </Text>
                    </View>
                    <Button
                        className="rounded-full"
                        disabled={busy}
                        fullWidth
                        onPress={reconnect.press}
                        size="lg"
                        variant="primary"
                    >
                        {slowReconnect ? (
                            <BusyText className="text-body font-sans-semibold" color={colors.primaryForeground}>
                                {t("settings.mercadoPago.connecting")}
                            </BusyText>
                        ) : (
                            reconnectLabel
                        )}
                    </Button>
                    {reconnect.gate === null ? null : (
                        <Text className="text-muted text-subtitle text-center">
                            {t(GATE_COPY[reconnect.gate].note)}
                        </Text>
                    )}
                    <InlineFailure message={reconnect.failure ? t(reconnect.failure) : null} />
                </View>
            ) : null}

            {link.recent.length > 0 ? (
                <SettingsSection
                    title={t(
                        link.status === "importing" ? "settings.mercadoPago.imported" : "settings.mercadoPago.recent"
                    )}
                >
                    <CompactRowsContext value>
                        <AmountsHiddenContext value={hidden}>
                            {link.recent.map((entry) => (
                                <EntryRow
                                    entry={entry}
                                    key={entry.id}
                                    nowMs={nowMs}
                                    showCents={showCents}
                                    use24Hour={use24Hour}
                                />
                            ))}
                        </AmountsHiddenContext>
                    </CompactRowsContext>
                </SettingsSection>
            ) : null}

            <View className="gap-3 pt-4">
                <Button
                    className="rounded-full"
                    disabled={busy}
                    fullWidth
                    onPress={confirmDisconnect}
                    size="lg"
                    variant="ghost"
                >
                    {slowDisconnect ? (
                        <BusyText className="text-body font-sans-semibold" color={colors.danger}>
                            {t("settings.mercadoPago.disconnecting")}
                        </BusyText>
                    ) : (
                        <Text className="text-danger text-body font-sans-semibold">
                            {t("settings.mercadoPago.disconnect")}
                        </Text>
                    )}
                </Button>
                <InlineFailure message={disconnectFailure ? t(disconnectFailure) : null} />
            </View>
        </View>
    );
}

function SheetBody() {
    const t = useTranslation();
    const result = useMercadoPagoState();
    if (result.kind === "loading" || result.kind === "signedOut") {
        return null;
    }
    if (result.kind === "error") {
        return (
            <View className="pt-4">
                <InlineFailure message={t("settings.mercadoPago.error.failed")} />
            </View>
        );
    }
    const { state } = result;
    return state.link === null ? (
        <ConnectView allowed={state.allowed} />
    ) : (
        <LinkedView allowed={state.allowed} link={state.link} />
    );
}

export function MercadoPagoSheet() {
    return (
        <>
            <Stack.Screen options={{ headerTitle: renderHeaderTitle, headerTitleAlign: "center" }} />
            <SheetFrame>
                <SheetBody />
            </SheetFrame>
        </>
    );
}
