import ArrowRight01Icon from "@hugeicons-pro/core-stroke-rounded/ArrowRight01Icon";
import Calendar03Icon from "@hugeicons-pro/core-stroke-rounded/Calendar03Icon";
import { HugeiconsIcon } from "@hugeicons/react-native";
import type { LedgerZone } from "@outlayr/money/zoned-calendar";
import type { Href } from "expo-router";
import { Pressable, View } from "react-native";

import { Text } from "@/components/text";
import { cn } from "@/components/tw";
import { useSetting } from "@/contexts/display-settings-context";
import { paymentDay } from "@/domain/dates";
import type { OriToday, TodayMatter } from "@/domain/ori-today";
import { useAccessibilityTextSize } from "@/hooks/use-accessibility-text-size";
import { useLanguage, useTranslation } from "@/i18n/context";
import { useColors } from "@/theme/use-colors";

import { matterHref } from "./ori-today";
import { useOriMoney } from "./use-ori-money";

interface News {
    danger: boolean;
    name: string;
    value: string;
}

/** What matters most today, on one line over a chat that is already going. */
export function OriNewsRow({
    onOpen,
    result,
    zone,
}: {
    onOpen: (href: Href) => void;
    result: Extract<OriToday, { kind: "matters" }>;
    zone: LedgerZone;
}) {
    const t = useTranslation();
    const { language } = useLanguage();
    const hidden = useSetting("hideAmounts");
    const stacked = useAccessibilityTextSize();
    const colors = useColors();
    const { shown } = useOriMoney();
    const { currency, matters, now } = result;
    const [matter] = matters;

    const newsOf = (about: TodayMatter): News => {
        if (about.kind === "short") {
            const { row } = about;
            return {
                danger: true,
                name: row.source.kind === "reserve" ? t("runway.reserveName") : row.name,
                value: t(hidden ? "chat.shortHidden" : "chat.short", { amount: shown(-row.balance, currency) }),
            };
        }
        if (about.kind === "charge" || about.kind === "due") {
            const { amount, currency: code, name } = about.kind === "charge" ? about.charge : about.due;
            const date = about.kind === "charge" ? about.charge.date : about.due.dueOn;
            const { when } = paymentDay(date, now, language, zone);
            return {
                danger: false,
                name,
                value: [when, hidden ? null : shown(amount, code)].filter(Boolean).join(" · "),
            };
        }
        const { amount, currency: code, name, spent } = about.budget;
        const over = about.kind === "overBudget";
        return {
            danger: over,
            name,
            value: hidden
                ? `${Math.round((100 * spent) / amount)}%`
                : t(over ? "chat.over" : "chat.left", { amount: shown(Math.abs(amount - spent), code) }),
        };
    };

    const { danger, name, value } = newsOf(matter);
    const title = [t("common.today"), name || t("today.payment")].join(" · ");
    return (
        <Pressable
            accessibilityLabel={`${title}, ${value}`}
            accessibilityRole="button"
            className="android:min-h-12 border-border mx-6 min-h-11 flex-row items-center gap-3 border-b py-3 active:opacity-60"
            onPress={() => onOpen(matterHref(matter))}
        >
            <HugeiconsIcon color={colors.foreground} icon={Calendar03Icon} size={18} strokeWidth={1.8} />
            <View className={cn("min-w-0 flex-1", !stacked && "flex-row flex-wrap items-center gap-x-3")}>
                <Text
                    className={cn("text-body text-foreground font-sans-semibold", !stacked && "grow")}
                    numberOfLines={stacked ? undefined : 1}
                >
                    {title}
                </Text>
                <Text
                    className={cn(
                        "text-body font-sans-semibold tabular-nums",
                        danger ? "text-danger" : "text-foreground"
                    )}
                >
                    {value}
                </Text>
            </View>
            <HugeiconsIcon color={colors.subtle} icon={ArrowRight01Icon} size={16} strokeWidth={2.2} />
        </Pressable>
    );
}
