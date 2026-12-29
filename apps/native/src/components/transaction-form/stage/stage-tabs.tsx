import { Pressable, ScrollView, View } from "react-native";

import { Text } from "@/components/text";
import { cn } from "@/components/tw";
import type { TranslationKey } from "@/i18n/catalog";
import { useTranslation } from "@/i18n/context";
import { useColors } from "@/theme/use-colors";

import type { StageStep } from "./stage-steps";

type StageTab = "account" | "amount" | "category" | "merchant" | "when";

const TABS: readonly { key: TranslationKey; step: StageStep; tab: StageTab }[] = [
    { key: "transaction.field.amount", step: "amount", tab: "amount" },
    { key: "transaction.field.merchant", step: "merchant", tab: "merchant" },
    { key: "transaction.field.category", step: "category", tab: "category" },
    { key: "transaction.field.account", step: "account", tab: "account" },
    { key: "transaction.field.when", step: "when", tab: "when" },
];

// The sub-steps are entered from a slot or a chip, so the strip keeps their parent lit while they are open. Splitting
// with people belongs to no tab.
const TAB_OF_STEP = {
    account: "account",
    amount: "amount",
    category: "category",
    currency: "amount",
    date: "when",
    endDate: "when",
    fee: "amount",
    feeCategory: "category",
    merchant: "merchant",
    paidVia: "account",
    people: null,
    personName: null,
    rate: "amount",
    rateCustom: "amount",
    rateUsd: "amount",
    repeat: "when",
    share: null,
    when: "when",
} as const satisfies Record<StageStep, StageTab | null>;

export function StageTabs({
    active,
    hideAmount = false,
    onSelect,
    wide = false,
}: {
    active: StageStep;
    /** The pad's columns put the amount on the right, so its tab would open an empty stage. */
    hideAmount?: boolean;
    onSelect: (step: StageStep) => void;
    /** The wide form's left pane: one scrolling row, since wrapping "When" strands it under the rest. */
    wide?: boolean;
}) {
    const { tint } = useColors();
    const t = useTranslation();
    const current = TAB_OF_STEP[active];
    const tabs = TABS.filter(({ tab }) => !(hideAmount && tab === "amount")).map(({ key, step, tab }) => {
        const selected = tab === current;
        return (
            <Pressable
                accessibilityRole="tab"
                accessibilityState={{ selected }}
                className="pb-2.5 active:opacity-60"
                key={tab}
                onPress={() => onSelect(step)}
            >
                <Text
                    className={cn(
                        "text-subtitle",
                        selected ? "font-sans-bold text-foreground" : "font-sans-semibold text-muted"
                    )}
                >
                    {t(key)}
                </Text>
                <View
                    className="absolute right-0 left-0 rounded-full"
                    pointerEvents="none"
                    style={{ backgroundColor: tint, bottom: -1, height: 2, opacity: selected ? 1 : 0 }}
                />
            </Pressable>
        );
    });

    return (
        <View className="border-separator border-b">
            {wide ? (
                <ScrollView
                    horizontal
                    contentContainerClassName="flex-row gap-x-3 pb-px"
                    showsHorizontalScrollIndicator={false}
                >
                    {tabs}
                </ScrollView>
            ) : (
                <View className="flex-row flex-wrap gap-x-6 gap-y-2">{tabs}</View>
            )}
        </View>
    );
}
