import { HeaderHeightContext } from "expo-router/react-navigation";
import { Button } from "panelui-native/components/button";
import { useContext } from "react";
import type { ReactNode } from "react";
import { Alert, Platform, ScrollView, useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { AmountsHiddenContext, RowAmount } from "@/components/amount-text";
import { BusyText } from "@/components/busy-text";
import { CloseToolbar } from "@/components/close-toolbar";
import { SHEET_CARD_GAP } from "@/components/currency-picker-sheet";
import { InlineFailure } from "@/components/form/inline-failure";
import { LinkRow } from "@/components/list/list-row";
import { RowShell } from "@/components/list/row-shell";
import { ConnectionLogo } from "@/components/settings/connection-logo";
import { CONNECTION_ROW_LOGO } from "@/components/settings/connection-row";
import { SettingsCard } from "@/components/settings/settings-card";
import { SheetHeader } from "@/components/sheet-header";
import { Text } from "@/components/text";
import { cn } from "@/components/tw";
import { useSheetBottomPadding } from "@/components/use-sheet-insets";
import { useDisplaySettings, useSetting } from "@/contexts/display-settings-context";
import { useNow } from "@/data/use-now";
import { formatSentenceDate, formatTime } from "@/domain/dates";
import { useAccessibilityTextSize } from "@/hooks/use-accessibility-text-size";
import { useLongWait } from "@/hooks/use-long-wait";
import type { MercadoPagoEntry, MercadoPagoLink } from "@/hooks/use-mercado-pago";
import type { TranslationKey } from "@/i18n/catalog";
import { useLanguage, useTranslation } from "@/i18n/context";
import type { TranslateFn } from "@/i18n/context";
import type { Language } from "@/i18n/languages";
import { isPad } from "@/lib/is-pad";
import { useColors } from "@/theme/use-colors";

const HERO_LOGO = 50;
const SHEET_BOTTOM = 28;
/** Below this, in split screen, the buttons and a failure would leave no room to scroll. */
const PINNED_MIN_HEIGHT = 560;
/** An iPad form sheet stops at this height, and at this far from a shorter window, or its last buttons get cut. */
const PAD_SHEET_HEIGHT = 720;
const PAD_SHEET_MARGIN = 112;

export type ConnectGate = "personal" | "pro" | "sync";

const GATE_COPY: Record<ConnectGate, { action: TranslationKey; note: TranslationKey }> = {
    personal: { action: "settings.banks.gate.personal.action", note: "settings.mercadoPago.needsPersonal" },
    pro: { action: "settings.mercadoPago.pro", note: "settings.mercadoPago.requiresPro" },
    sync: { action: "settings.banks.gate.sync.action", note: "settings.bankEmails.needsSync" },
};

/** Signing in to Mercado Pago, the first time or again. A gate is what the button opens instead. */
export interface MercadoPagoConnect {
    busy: boolean;
    disabled: boolean;
    failure: TranslationKey | null;
    gate: ConnectGate | null;
    press: () => void;
}

export interface MercadoPagoDisconnect {
    busy: boolean;
    failure: TranslationKey | null;
    /** Runs once the person has confirmed. */
    run: () => void;
}

/**
 * Stays mounted while its body changes, so the close button never blinks. No background of its own: `fitToContents`
 * leaves the bottom inset to the sheet, and a second color would show there.
 */
export function MercadoPagoFrame({ children }: { children: ReactNode }) {
    const t = useTranslation();
    const { height } = useWindowDimensions();
    const insets = useSafeAreaInsets();
    const room = isPad ? Math.min(height - PAD_SHEET_MARGIN, PAD_SHEET_HEIGHT) : height - insets.top - SHEET_CARD_GAP;
    return (
        <View collapsable={false} style={{ maxHeight: room }}>
            <SheetHeader title={t("settings.mercadoPago.title")} />
            <CloseToolbar placement="left" />
            {children}
        </View>
    );
}

/** Empty while the state loads: it still holds the header's height, which iOS sizes the sheet by. */
export function MercadoPagoBody({ children, footer }: { children?: ReactNode; footer?: ReactNode }) {
    const headerHeight = useContext(HeaderHeightContext) ?? 0;
    const sheetBottom = useSheetBottomPadding(SHEET_BOTTOM);
    const { height } = useWindowDimensions();
    // At the largest sizes the buttons alone would fill the sheet, so they scroll with the rest.
    const largeText = useAccessibilityTextSize();
    const pinned = !largeText && height >= PINNED_MIN_HEIGHT;
    const actions = footer ? <View className="gap-2 pt-1.5">{footer}</View> : null;
    return (
        <>
            {/* Also keeps the list off the first-child chain, where react-native-screens stretches it to the sheet. */}
            <View collapsable={false} style={{ height: Platform.OS === "ios" ? headerHeight : 0 }} />
            <ScrollView
                contentContainerStyle={{
                    paddingBottom: pinned && actions ? 0 : sheetBottom,
                    paddingHorizontal: 16,
                }}
                contentInsetAdjustmentBehavior="never"
                showsVerticalScrollIndicator={false}
                style={{ flexGrow: 0 }}
            >
                {children}
                {pinned ? null : actions}
            </ScrollView>
            {pinned && actions ? (
                <View className="px-4" style={{ paddingBottom: sheetBottom }}>
                    {actions}
                </View>
            ) : null}
        </>
    );
}

function HeroLogo() {
    return (
        <View className="android:pt-1.5 items-center pb-4">
            <ConnectionLogo id="mercadoPago" size={HERO_LOGO} />
        </View>
    );
}

function ConnectButton({
    connect,
    disabled,
    label,
    note,
}: {
    connect: MercadoPagoConnect;
    disabled: boolean;
    label: TranslationKey;
    /** Shown while nothing stands in the way; a gate brings its own. */
    note?: TranslationKey;
}) {
    const t = useTranslation();
    const colors = useColors();
    const slow = useLongWait(connect.busy);
    const gate = connect.gate === null ? null : GATE_COPY[connect.gate];
    const shownNote = gate?.note ?? note;
    return (
        <>
            <InlineFailure message={connect.failure ? t(connect.failure) : null} />
            {shownNote ? <Text className="text-footnote text-muted px-1 pb-1">{t(shownNote)}</Text> : null}
            <Button
                className="rounded-full"
                disabled={disabled}
                fullWidth
                onPress={connect.press}
                size="lg"
                variant="primary"
            >
                {slow ? (
                    <BusyText className="text-body font-sans-semibold" color={colors.primaryForeground}>
                        {t("settings.mercadoPago.connecting")}
                    </BusyText>
                ) : (
                    t(gate?.action ?? label)
                )}
            </Button>
        </>
    );
}

function DisconnectButton({ disabled, disconnect }: { disabled: boolean; disconnect: MercadoPagoDisconnect }) {
    const t = useTranslation();
    const colors = useColors();
    const slow = useLongWait(disconnect.busy);
    const confirm = () => {
        Alert.alert(t("settings.mercadoPago.disconnectTitle"), t("settings.mercadoPago.disconnectBody"), [
            { style: "cancel", text: t("common.cancel") },
            { onPress: disconnect.run, style: "destructive", text: t("settings.mercadoPago.disconnectConfirm") },
        ]);
    };
    return (
        <>
            <InlineFailure message={disconnect.failure ? t(disconnect.failure) : null} />
            <Button className="rounded-full" disabled={disabled} fullWidth onPress={confirm} size="lg" variant="ghost">
                {slow ? (
                    <BusyText className="text-body font-sans-semibold" color={colors.danger}>
                        {t("settings.mercadoPago.disconnecting")}
                    </BusyText>
                ) : (
                    <Text className="text-danger text-body font-sans-semibold text-center">
                        {t("settings.mercadoPago.disconnect")}
                    </Text>
                )}
            </Button>
        </>
    );
}

export function MercadoPagoOffer({ connect }: { connect: MercadoPagoConnect }) {
    const t = useTranslation();
    return (
        <MercadoPagoBody
            footer={
                <ConnectButton
                    connect={connect}
                    disabled={connect.disabled}
                    label="settings.mercadoPago.connect"
                    note="settings.mercadoPago.requiresPro"
                />
            }
        >
            <HeroLogo />
            <SettingsCard>
                <LinkRow
                    detail={t("settings.mercadoPago.payments.body")}
                    title={t("settings.mercadoPago.payments.title")}
                />
                <LinkRow detail={t("settings.mercadoPago.autolog.body")} title={t("settings.hub.autolog")} />
                <LinkRow
                    detail={t("settings.mercadoPago.signin.body")}
                    title={t("settings.mercadoPago.signin.title")}
                />
            </SettingsCard>
        </MercadoPagoBody>
    );
}

export function MercadoPagoUnreadable() {
    const t = useTranslation();
    return (
        <MercadoPagoBody>
            <HeroLogo />
            <InlineFailure message={t("settings.mercadoPago.error.failed")} />
        </MercadoPagoBody>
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

function EntryRow({ entry, nowMs }: { entry: MercadoPagoEntry; nowMs: number }) {
    const t = useTranslation();
    const { language } = useLanguage();
    const { showCents, use24Hour } = useDisplaySettings().state;
    const stacked = useAccessibilityTextSize();
    const amount = (
        <RowAmount
            amount={entry.amount}
            code={entry.currency}
            income={entry.income}
            isFuture={false}
            quiet
            showCents={showCents}
        />
    );
    const when = entryWhen(new Date(entry.date), nowMs, use24Hour, language, t);
    return (
        <RowShell
            below={stacked ? amount : undefined}
            detail={`${t(`settings.mercadoPago.kind.${entry.kind}`)} · ${when}`}
            title={entry.name.trim() === "" ? t("settings.mercadoPago.title") : entry.name}
        >
            {stacked ? null : amount}
        </RowShell>
    );
}

function AccountCard({ link, nowMs }: { link: MercadoPagoLink; nowMs: number }) {
    const t = useTranslation();
    const { language } = useLanguage();
    const { use24Hour } = useDisplaySettings().state;
    const name = link.account?.name ?? null;
    const email = link.account?.email ?? null;
    const stacked = useAccessibilityTextSize();
    const synced = (
        <Text className={cn("text-caption text-muted", !stacked && "shrink text-right")}>
            {link.syncedAt === null ? t("common.never") : syncWhen(link.syncedAt, nowMs, use24Hour, language, t)}
        </Text>
    );
    return (
        <SettingsCard>
            <LinkRow
                detail={name !== null && email !== null ? email : undefined}
                leading={<ConnectionLogo id="mercadoPago" size={CONNECTION_ROW_LOGO} />}
                title={name ?? email ?? t("settings.mercadoPago.title")}
                value={t(link.status === "reconnect" ? "settings.mercadoPago.hub.expired" : "settings.hub.connected")}
            />
            {/* Not a `LinkRow`: on Android it would cut a long time instead of wrapping it. */}
            <RowShell below={stacked ? synced : undefined} title={t("settings.mercadoPago.lastSync")}>
                {stacked ? null : synced}
            </RowShell>
        </SettingsCard>
    );
}

/** A row's look, with a title screen readers can jump to. */
function Notice({ body, problem = false, title }: { body: string; problem?: boolean; title: string }) {
    return (
        <SettingsCard>
            <View className="min-h-12 justify-center py-2">
                <Text
                    accessibilityRole="header"
                    className={cn("text-subtitle font-sans-semibold", problem ? "text-danger" : "text-foreground")}
                >
                    {title}
                </Text>
                <Text className="text-footnote text-muted">{body}</Text>
            </View>
        </SettingsCard>
    );
}

export function MercadoPagoLinked({
    disconnect,
    link,
    reconnect,
}: {
    disconnect: MercadoPagoDisconnect;
    link: MercadoPagoLink;
    reconnect: MercadoPagoConnect;
}) {
    const t = useTranslation();
    const hidden = useSetting("hideAmounts");
    const nowMs = useNow();
    const busy = reconnect.disabled || disconnect.busy;
    const importing = link.status === "importing";
    const expired = link.status === "reconnect";
    return (
        <MercadoPagoBody
            footer={
                <>
                    {expired ? (
                        <ConnectButton
                            connect={reconnect}
                            disabled={busy}
                            label="settings.mercadoPago.reconnectAction"
                        />
                    ) : null}
                    <DisconnectButton disabled={busy} disconnect={disconnect} />
                </>
            }
        >
            <AccountCard link={link} nowMs={nowMs} />
            {importing ? (
                <Notice
                    body={t("settings.mercadoPago.importing.body", { count: link.imported })}
                    title={t("settings.mercadoPago.importing.title")}
                />
            ) : null}
            {expired ? (
                <Notice
                    body={t("settings.mercadoPago.expired.body")}
                    problem
                    title={t("settings.mercadoPago.expired.title")}
                />
            ) : null}
            {link.recent.length > 0 ? (
                <SettingsCard title={t(importing ? "settings.mercadoPago.imported" : "settings.mercadoPago.recent")}>
                    <AmountsHiddenContext value={hidden}>
                        {link.recent.map((entry) => (
                            <EntryRow entry={entry} key={entry.id} nowMs={nowMs} />
                        ))}
                    </AmountsHiddenContext>
                </SettingsCard>
            ) : null}
        </MercadoPagoBody>
    );
}
