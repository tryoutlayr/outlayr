import { Image } from "expo-image";
import { Platform, View } from "react-native";

import defaultIcon from "@/assets/images/app-icon-previews/default.png";
import macawIcon from "@/assets/images/app-icon-previews/ori-macaw.png";
import receiptIcon from "@/assets/images/app-icon-previews/receipt.png";
import oriNotifications from "@/assets/images/ori/notifications.webp";
import { AccountTile } from "@/components/account-tile";
import type { PressScaleProps } from "@/components/press-scale";
import { AreaTile } from "@/components/settings/area-tile";
import { useBiometricLock, useBiometricName } from "@/components/settings/biometric-lock";
import { LogoStack } from "@/components/settings/logo-tile";
import { Text } from "@/components/text";
import { useAppSettings, useDisplaySettings } from "@/contexts/display-settings-context";
import { useDatabase } from "@/contexts/local-data-context";
import { useBankAccounts, useOverviewOf } from "@/data/accounts";
import { useGlobalCurrency } from "@/data/app-meta";
import { useTransactionCount } from "@/data/transactions";
import { useNow } from "@/data/use-now";
import { formatSignedAmount } from "@/domain/account-display";
import { currencySymbol, formatFixed, maskedAmount } from "@/domain/money";
import { useLanguage, useTranslation } from "@/i18n/context";
import { ACCENT_OPTIONS } from "@/lib/accent-options";
import { currencyName } from "@/screens/onboarding/money";
import { themePreferenceForValue } from "@/theme/theme-preference";
import { useAreaColors } from "@/theme/use-area-colors";
import { useIsDark } from "@/theme/use-is-dark";

import { useNoticesOn } from "./notices-on";

/** What reaches the pressable, so a tile can be the child of a link. */
export type HomeTileProps = Omit<PressScaleProps, "children" | "className">;

const ACCOUNT_LOGOS = 2;
const ACCOUNT_LOGO = 20;
const ACCENT_DOTS = 3;

export function LedgerTile(props: HomeTileProps) {
    const db = useDatabase();
    const t = useTranslation();
    const { language } = useLanguage();
    const { showCents } = useDisplaySettings().state;
    const hidden = useAppSettings().state.get("hideAmounts");
    const currency = useGlobalCurrency(db);
    const accounts = useBankAccounts(db);
    const { overview } = useOverviewOf(db, accounts, currency, useNow());
    const title = t("settings.section.ledger");
    const census = t("accounts.census", { count: accounts.length });
    // The same mark as the Log shelf: an account in a currency with no rate counts as zero in the total.
    const detail = hidden || (overview?.exact ?? true) ? census : `${census} · ${currency}?`;
    const logos = accounts
        .filter((account) => account.imageUri !== null)
        .slice(0, ACCOUNT_LOGOS)
        .map((account) => ({
            id: account.id,
            logo: <AccountTile account={account} radius={ACCOUNT_LOGO * 0.27} size={ACCOUNT_LOGO} />,
        }));
    const shown =
        overview &&
        (hidden ? maskedAmount(currency) : formatSignedAmount(overview.total, currency, showCents, language));
    return (
        <AreaTile
            {...props}
            {...(hidden && { accessibilityLabel: `${title}, ${detail}, ${t("voice.answer.hidden")}` })}
            amount={shown ?? undefined}
            area="ledger"
            art={logos.length === 0 ? undefined : <LogoStack logos={logos} size={ACCOUNT_LOGO} />}
            detail={detail}
            icon="Wallet01"
            title={title}
            wide
        />
    );
}

function Coin({ color, size, symbol }: { color: string; size: number; symbol: string }) {
    return (
        <View
            className="items-center justify-center rounded-full px-1"
            style={{
                backgroundColor: color,
                borderColor: "rgba(255, 255, 255, 0.25)",
                borderWidth: size / 15,
                height: size,
                width: size,
            }}
        >
            <Text
                adjustsFontSizeToFit
                allowFontScaling={false}
                className="font-sans-bold"
                numberOfLines={1}
                style={{ color: "#ffffff", fontSize: size / 2, lineHeight: size * 0.62 }}
            >
                {symbol}
            </Text>
        </View>
    );
}

/** The ledger's own currency in front, and a second one behind it. */
function Coins({ currency }: { currency: string }) {
    return (
        <View style={{ height: 40, width: 53 }}>
            <View style={{ left: 0, position: "absolute", top: 10 }}>
                <Coin color="#3f7fb5" size={26} symbol={currency === "EUR" ? "$" : "€"} />
            </View>
            <View style={{ position: "absolute", right: 0 }}>
                <Coin color="#0b7a4b" size={38} symbol={currencySymbol(currency)} />
            </View>
        </View>
    );
}

export function MoneyTile(props: HomeTileProps) {
    const t = useTranslation();
    const { language } = useLanguage();
    const currency = useGlobalCurrency(useDatabase());
    return (
        <AreaTile
            {...props}
            area="money"
            art={<Coins currency={currency} />}
            detail={currencyName(currency, language)}
            icon="Coins01"
            title={t("settings.section.money")}
        />
    );
}

function AccentDots() {
    const scheme = useIsDark() ? "dark" : "light";
    const { ground } = useAreaColors("appearance");
    return (
        <View className="flex-row">
            {ACCENT_OPTIONS.flatMap((accent) => accent[scheme] ?? [])
                .slice(0, ACCENT_DOTS)
                .map((color) => (
                    <View
                        className="-ml-1 size-[19px] rounded-full border-2"
                        key={color}
                        style={{ backgroundColor: color, borderColor: ground }}
                    />
                ))}
        </View>
    );
}

const APP_ICONS = (
    <View className="flex-row gap-1">
        {[macawIcon, defaultIcon].map((source) => (
            <Image
                accessible={false}
                contentFit="cover"
                key={source}
                source={source}
                style={{ borderRadius: 6, height: 28, width: 28 }}
            />
        ))}
    </View>
);

export function AppearanceTile(props: HomeTileProps) {
    const t = useTranslation();
    const preference = themePreferenceForValue(useAppSettings().state.get("colorScheme"));
    return (
        <AreaTile
            {...props}
            area="appearance"
            art={Platform.OS === "android" ? <AccentDots /> : APP_ICONS}
            detail={t(`settings.colorScheme.${preference}`)}
            icon="PaintBoard"
            title={t("settings.section.appearance")}
        />
    );
}

const ORI_WITH_A_BELL = (
    <Image accessible={false} contentFit="contain" source={oriNotifications} style={{ height: 44, width: 54 }} />
);

export function NotificationsTile(props: HomeTileProps) {
    const t = useTranslation();
    const count = useNoticesOn();
    return (
        <AreaTile
            {...props}
            area="notifications"
            art={ORI_WITH_A_BELL}
            detail={count === 0 ? t("settings.home.noticesNone") : t("settings.home.notices", { count })}
            icon="Bell"
            title={t("settings.row.notifications")}
        />
    );
}

export function PrivacyTile(props: HomeTileProps) {
    const t = useTranslation();
    const { on } = useBiometricLock();
    const name = useBiometricName();
    const withName = name === null ? null : t(on ? "settings.home.lock.on" : "settings.home.lock.off", { name });
    const withFingerprint = t(on ? "settings.home.lock.onFingerprint" : "settings.home.lock.offFingerprint");
    return (
        <AreaTile
            {...props}
            area="privacy"
            detail={withName ?? withFingerprint}
            icon="Shield01"
            status={on ? { label: t("settings.home.lock.active"), on } : undefined}
            title={t("settings.section.privacy")}
        />
    );
}

const TILTED_RECEIPT = (
    <Image
        accessible={false}
        contentFit="cover"
        source={receiptIcon}
        style={{ borderRadius: 8, height: 34, transform: [{ rotate: "6deg" }], width: 34 }}
    />
);

export function DataTile(props: HomeTileProps) {
    const t = useTranslation();
    const { language } = useLanguage();
    const count = useTransactionCount(useDatabase());
    return (
        <AreaTile
            {...props}
            area="data"
            art={TILTED_RECEIPT}
            detail={t("settings.home.transactions", { count, shown: formatFixed(count, 0, language) })}
            icon="Cloud"
            title={t("settings.section.data")}
        />
    );
}
