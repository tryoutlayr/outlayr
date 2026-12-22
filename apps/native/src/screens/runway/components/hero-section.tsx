import type { LedgerZone } from "@outlayr/money/zoned-calendar";
import { View } from "react-native";

import { HeroNumber } from "@/components/amount-text";
import { HERO_TYPE } from "@/components/hero-type";
import { Text } from "@/components/text";
import { cn } from "@/components/tw";
import type { Runway, RunwayMonth } from "@/data/runway";
import { formatSignedAmount } from "@/domain/account-display";
import { formatSentenceDate } from "@/domain/dates";
import { maskedAmount } from "@/domain/money";
import type { RunwayDay } from "@/domain/runway-chart";
import { useTranslation } from "@/i18n/context";
import type { Language } from "@/i18n/languages";

import { rowName } from "../labels";

interface BalanceHeroProps {
    android: boolean;
    balance: number;
    currency: string;
    exact: boolean;
    hidden: boolean;
    showCents: boolean;
    textColor: string;
    subColor: string;
}

function BalanceHero({ android, balance, currency, exact, hidden, showCents, textColor, subColor }: BalanceHeroProps) {
    return (
        <View className="flex-row items-baseline gap-2 pt-3">
            {hidden ? (
                <Text
                    className={cn("font-sans-bold tabular-nums", textColor)}
                    style={[{ fontSize: 44 * HERO_TYPE.scale }, HERO_TYPE.face]}
                >
                    {maskedAmount(currency)}
                </Text>
            ) : (
                <HeroNumber
                    amount={balance}
                    brandFace
                    code={currency}
                    showCents={showCents}
                    sign={balance < 0 ? "-" : ""}
                    size={44}
                    toneClass={textColor}
                />
            )}
            {exact ? null : (
                <Text className={cn("font-sans-semibold text-label", android ? subColor : "text-subtle")}>
                    {`${currency}?`}
                </Text>
            )}
        </View>
    );
}

interface HeroSectionProps {
    android: boolean;
    currency: string;
    hidden: boolean;
    language: Language;
    month: RunwayMonth;
    mutedColor: string;
    runway: Runway;
    selected: RunwayDay | null;
    showCents: boolean;
    textColor: string;
    zone: LedgerZone;
}

export function HeroSection({
    android,
    currency,
    hidden,
    language,
    month,
    mutedColor,
    runway,
    selected,
    showCents,
    textColor,
    zone,
}: HeroSectionProps) {
    const t = useTranslation();
    const money = (amount: number) =>
        hidden ? maskedAmount(currency) : formatSignedAmount(amount, currency, showCents, language);
    if (runway.status === "due") {
        return (
            <>
                <BalanceHero
                    android={android}
                    balance={month.outflows}
                    currency={currency}
                    exact={runway.exact}
                    hidden={hidden}
                    showCents={showCents}
                    subColor={mutedColor}
                    textColor={textColor}
                />
                <Text className={cn("text-body pt-1", mutedColor)}>
                    {t("runway.due.line", {
                        amount: money(runway.spending),
                        count: month.rows.filter((row) => row.amount < 0).length,
                    })}
                </Text>
            </>
        );
    }
    const balance = selected === null ? month.closing : selected.close;
    let line;
    if (selected !== null) {
        const { rows } = selected;
        if (rows.length === 0) {
            line = <Text className={cn("text-body pt-1", mutedColor)}>{t("runway.nothingScheduled")}</Text>;
        } else if (rows.length === 1) {
            const [only] = rows;
            line =
                only === undefined ? null : (
                    <Text className={cn("text-body pt-1", textColor)}>
                        {t("runway.after.entry", {
                            amount: money(Math.abs(only.amount)),
                            name: rowName(only, t),
                        })}
                    </Text>
                );
        } else {
            line = (
                <Text className={cn("text-body pt-1", textColor)}>
                    {t("runway.after.entries", { count: rows.length })}
                </Text>
            );
        }
    } else if (month.low.balance < 0) {
        line = (
            <Text className="text-danger text-body pt-1">
                {t("runway.short", {
                    amount: money(Math.abs(month.low.balance)),
                    date: formatSentenceDate(month.low.date, language, zone),
                })}
            </Text>
        );
    } else {
        line = (
            <Text className="text-body pt-1">
                <Text className={textColor}>
                    {t("runway.low", {
                        amount: money(month.low.balance),
                        date: formatSentenceDate(month.low.date, language, zone),
                    })}
                </Text>
                <Text className={mutedColor}>
                    {` · ${t(runway.goalsOn ? "runway.includesGoals" : "runway.scheduledOnly")}`}
                </Text>
            </Text>
        );
    }
    return (
        <>
            <BalanceHero
                android={android}
                balance={balance}
                currency={currency}
                exact={runway.exact}
                hidden={hidden}
                showCents={showCents}
                subColor={mutedColor}
                textColor={textColor}
            />
            {line}
        </>
    );
}
