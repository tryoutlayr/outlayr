import ArrowRight01Icon from "@hugeicons-pro/core-stroke-rounded/ArrowRight01Icon";
import ArrowUpRight01Icon from "@hugeicons-pro/core-stroke-rounded/ArrowUpRight01Icon";
import { HugeiconsIcon } from "@hugeicons/react-native";
import type { Period, Tier } from "@outlayr/money/pro-catalog";
import { Pressable, View } from "react-native";

import { LinkRow } from "@/components/list/list-row";
import { SettingsCard } from "@/components/settings/settings-card";
import { solidIcon } from "@/components/settings/settings-solid-icons";
import { Text } from "@/components/text";
import { cn } from "@/components/tw";
import { formatSentenceDate } from "@/domain/dates";
import type { HeldProduct } from "@/domain/held-products";
import { useAccessibilityTextSize } from "@/hooks/use-accessibility-text-size";
import type { TranslationKey } from "@/i18n/catalog";
import { useLanguage, useTranslation } from "@/i18n/context";
import type { TranslateFn } from "@/i18n/context";
import type { Language } from "@/i18n/languages";
import { openWebLink } from "@/lib/web-link";
import { useColors } from "@/theme/use-colors";

const TIER_NAME = {
    banking: "settings.proPlan.banking",
    pro: "settings.proPlan.pro",
    pro_banking: "settings.proPlan.proBanking",
} as const satisfies Record<Tier, TranslationKey>;

const PERIOD_NAME = {
    annual: "settings.proPlan.annual",
    lifetime: "settings.proPlan.lifetime",
    monthly: "settings.proPlan.monthly",
} as const satisfies Record<Period, TranslationKey>;

/** Where the gold ends, the same in both themes. */
const GOLD_END = "#f5cc74";

function nameOf({ plan }: HeldProduct, t: TranslateFn): string {
    if (plan === null) {
        return t(TIER_NAME.pro);
    }
    return `${t(TIER_NAME[plan.tier])} · ${t(PERIOD_NAME[plan.period])}`;
}

function statusOf({ status }: HeldProduct, t: TranslateFn, language: Language): string | null {
    if (status === null) {
        return null;
    }
    if (status.kind === "lifetime") {
        return t("pro.status.lifetime");
    }
    const date = formatSentenceDate(status.on, language);
    if (status.kind === "trial") {
        return t("pro.status.trial", { date });
    }
    return status.kind === "renews" ? t("pro.status.renews", { date }) : t("pro.status.ends", { date });
}

export interface ProPlanProps {
    /** Set while the store is failing to charge. */
    fixPaymentUrl: string | null;
    /** Empty until the store answers, and for a Pro it knows nothing about. */
    held: readonly HeldProduct[];
    /** Null when there is no subscription to manage, as with lifetime. */
    manageUrl: string | null;
    onOpen: () => void;
    /** Bought on this phone and tied to no account. */
    signedOut: boolean;
}

export function ProPlan({ fixPaymentUrl, held, manageUrl, onOpen, signedOut }: ProPlanProps) {
    const t = useTranslation();
    const { language } = useLanguage();
    const plans = held.map((product) => ({
        id: product.productId,
        name: nameOf(product, t),
        status: statusOf(product, t, language),
    }));
    const manage = manageUrl === null ? null : () => openWebLink(manageUrl);
    return (
        <>
            {fixPaymentUrl === null ? null : (
                <SettingsCard>
                    <LinkRow
                        destructive
                        external
                        icon="CreditCard"
                        onPress={() => openWebLink(fixPaymentUrl)}
                        tint="red"
                        title={t("settings.proPlan.paymentFailed")}
                    />
                </SettingsCard>
            )}
            {signedOut ? (
                <SettingsCard>
                    <LinkRow
                        detail={[t("settings.panel.notOnAccount"), ...plans.map(({ status }) => status)]
                            .filter(Boolean)
                            .join("\n")}
                        icon="Star"
                        onPress={onOpen}
                        tint="stone"
                        title={plans.map(({ name }) => name).join(", ") || t("settings.proPlan.pro")}
                    />
                    {manage === null ? null : (
                        <LinkRow external icon="CreditCard" onPress={manage} title={t("settings.proPlan.manage")} />
                    )}
                </SettingsCard>
            ) : (
                <GoldCard
                    onManage={manage}
                    onOpen={onOpen}
                    plans={plans.length === 0 ? [{ id: "pro", name: t("pro.entry.title"), status: null }] : plans}
                />
            )}
        </>
    );
}

interface GoldCardProps {
    onManage: (() => void) | null;
    onOpen: () => void;
    plans: readonly { id: string; name: string; status: string | null }[];
}

/** The plan opens its own page, and the store's page has a button of its own beside it. */
function GoldCard({ onManage, onOpen, plans }: GoldCardProps) {
    const t = useTranslation();
    const colors = useColors();
    const largeText = useAccessibilityTextSize();
    const crown = <HugeiconsIcon color={colors.proForeground} icon={solidIcon("Crown").glyph} size={26} />;
    const chevron =
        onManage === null ? (
            <HugeiconsIcon color={colors.proForeground} icon={ArrowRight01Icon} size={16} strokeWidth={2.6} />
        ) : null;
    const words = (
        <View className={cn("gap-2", !largeText && "flex-1")}>
            {plans.map(({ id, name, status }) => (
                <View key={id}>
                    <Text className="text-callout font-sans-bold text-pro-foreground">{name}</Text>
                    {status === null ? null : (
                        <Text className="text-footnote font-sans-semibold text-pro-foreground opacity-80">
                            {status}
                        </Text>
                    )}
                </View>
            ))}
        </View>
    );
    return (
        <View
            className={cn("mb-2.5 overflow-hidden rounded-[20px]", !largeText && "flex-row")}
            style={{
                borderCurve: "continuous",
                experimental_backgroundImage: `linear-gradient(105deg, ${colors.pro}, ${GOLD_END})`,
            }}
        >
            <Pressable
                accessibilityRole="button"
                className={cn(
                    "px-4 py-3 active:opacity-60",
                    largeText ? "gap-2" : "min-h-16 flex-1 flex-row items-center gap-3"
                )}
                onPress={onOpen}
                testID="settings-plan"
            >
                {largeText ? (
                    <View className="flex-row items-center justify-between">
                        {crown}
                        {chevron}
                    </View>
                ) : (
                    crown
                )}
                {words}
                {largeText ? null : chevron}
            </Pressable>
            {onManage === null ? null : (
                <Pressable
                    accessibilityRole="link"
                    className={cn(
                        "min-h-11 flex-row items-center gap-1 px-4 active:opacity-60",
                        largeText ? "pb-3" : "pl-0"
                    )}
                    onPress={onManage}
                >
                    <Text className="text-subtitle font-sans-bold text-pro-foreground">
                        {t("settings.proPlan.manage")}
                    </Text>
                    <HugeiconsIcon color={colors.proForeground} icon={ArrowUpRight01Icon} size={15} strokeWidth={2.4} />
                </Pressable>
            )}
        </View>
    );
}
