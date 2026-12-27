import { useState } from "react";
import { ScrollView, useWindowDimensions, View } from "react-native";
import { useReducedMotion } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { AmountNumpad } from "@/components/amount-numpad";
import { FlowAmount } from "@/components/amount-text";
import { FIRST_RUN_KEYPAD, SHORT_SCREEN_HEIGHT } from "@/components/first-run-parts";
import { OriPeek } from "@/components/ori-step/ori-scene";
import { OriStep } from "@/components/ori-step/ori-step";
import { Text } from "@/components/text";
import { cn } from "@/components/tw";
import { useDatabase } from "@/contexts/local-data-context";
import { useGlobalCurrency, useMeta } from "@/data/app-meta";
import { currencySymbol, minorUnitsFor, symbolPrefix } from "@/domain/money";
import { numberToNumpad, numpadToNumber } from "@/domain/numpad";
import { monthIn } from "@/domain/onboarding-picks";
import { oriProgress } from "@/domain/onboarding-steps";
import { useDailySpend } from "@/hooks/use-daily-spend";
import { useTranslation } from "@/i18n/context";
import { useOnChange } from "@/lib/lifecycle";
import { trackOnboarding } from "@/lib/onboarding-events";

import { useSavePicks } from "./use-save-picks";

const ORI_WIDTH = 148;
const ORI_WIDTH_SHORT = 64;
/** Below this usable height she would push the keypad's last rows out of sight. */
const ORI_MIN_HEIGHT = 600;
/** Her height above the box's edge, per point of width. */
const ORI_RISE = 0.72;

export function OriSpend() {
    const t = useTranslation();
    const reduced = useReducedMotion();
    const { height } = useWindowDimensions();
    const insets = useSafeAreaInsets();
    const db = useDatabase();
    const currency = useGlobalCurrency(db);
    const stored = monthIn(useMeta(db, "onboardingPicks"), currency);
    const [value, setValue] = useState(() => numberToNumpad(stored, minorUnitsFor(currency)));
    // The plan edits this on its own screen, and coming back here must not bring the old answer with it.
    useOnChange([stored], () => {
        setValue(numberToNumpad(stored, minorUnitsFor(currency)));
    });
    const amount = numpadToNumber(value);
    const daily = useDailySpend(db, amount);
    const { busy, error, save } = useSavePicks("/onboarding/reminder");
    const symbol = symbolPrefix(currencySymbol(currency));
    const short = height < SHORT_SCREEN_HEIGHT;
    const oriWidth = short ? ORI_WIDTH_SHORT : ORI_WIDTH;
    const oriFits = height - insets.top - insets.bottom >= ORI_MIN_HEIGHT;

    return (
        <OriStep
            action={{
                disabled: amount <= 0 || busy,
                label: t("common.continue"),
                onPress: () => save(() => ({ month: { amount, currency } })),
            }}
            error={error}
            progress={oriProgress("spend")}
            skip={{
                label: t("onboarding.spend.skip"),
                onPress: () => {
                    trackOnboarding("onboarding_budget", { outcome: "skipped" });
                    void save(() => ({ month: null }));
                },
            }}
            title={t("onboarding.ori.spend.title")}
        >
            <ScrollView alwaysBounceVertical={false} className="flex-1" contentContainerClassName="grow gap-4">
                <View className="grow justify-center" style={{ paddingTop: oriFits ? oriWidth * ORI_RISE : 0 }}>
                    <View
                        className={cn(
                            "border-fr-ink bg-fr-card items-center rounded-[24px] border-[2.5px] px-4",
                            short ? "pt-2 pb-1.5" : "pt-5 pb-3.5"
                        )}
                    >
                        <FlowAmount
                            amount={amount}
                            className="font-sans-bold text-fr-ink text-[54px] leading-[60px] tracking-[-1.5px] tabular-nums"
                            code={currency}
                            prefix={symbol}
                            showCents={amount % 1 !== 0}
                            still
                        />
                        <View
                            aria-hidden={amount <= 0}
                            className={cn("flex-row items-baseline gap-1.5", amount <= 0 && "opacity-0")}
                        >
                            <FlowAmount
                                amount={daily.perDay}
                                className="font-sans-semibold text-fr-ink text-[20px] tabular-nums"
                                code={currency}
                                prefix={symbol}
                                showCents={false}
                                still={reduced}
                            />
                            <Text className="text-fr-muted text-subtitle">{t("onboarding.reveal.perDay")}</Text>
                        </View>
                        {oriFits ? <OriPeek width={oriWidth} /> : null}
                    </View>
                </View>
                <View className={FIRST_RUN_KEYPAD}>
                    <AmountNumpad
                        code={currency}
                        fill
                        minorUnits={minorUnitsFor(currency)}
                        onChange={setValue}
                        showDisplay={false}
                        value={value}
                    />
                </View>
            </ScrollView>
        </OriStep>
    );
}
