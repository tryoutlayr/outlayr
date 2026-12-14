import * as Schema from "effect/Schema";
import { Pressable, View } from "react-native";

import { Text } from "@/components/text";
import type { TranslationKey } from "@/i18n/catalog";
import { useTranslation } from "@/i18n/context";

import { GoodCheck } from "./paywall-icons";
import { PAYWALL } from "./paywall-palette";

export const CancelReason = Schema.Literals(["no_payment_method", "too_expensive", "just_looking", "something_else"]);
type Reason = typeof CancelReason.Type;

const LABELS = {
    just_looking: "pro.cancelAsk.justLooking",
    no_payment_method: "pro.cancelAsk.noPaymentMethod",
    something_else: "pro.cancelAsk.somethingElse",
    too_expensive: "pro.cancelAsk.tooExpensive",
} as const satisfies Record<Reason, TranslationKey>;

export type CancelAskState = "asking" | "answered";

// Module state lives as long as the app process, which is the session the question is capped to.
const session = { asked: false };

// The privacy notice for the answer takes effect on this day (CANCEL_REASON_NOTICE_AT_MS in the backend's legal.ts).
const ASK_FROM_MS = Date.UTC(2027, 0, 15);

export const cancelAskAvailable = () => !session.asked && Date.now() >= ASK_FROM_MS;

// Spent on layout, not when the purchase resolves: a paywall closed during the post-cancel refresh never showed it.
const markAsked = () => {
    session.asked = true;
};

function Answer({
    disabled,
    onAnswer,
    reason,
}: {
    disabled: boolean;
    onAnswer: (reason: Reason) => void;
    reason: Reason;
}) {
    const t = useTranslation();
    return (
        <Pressable
            accessibilityRole="button"
            disabled={disabled}
            onPress={() => onAnswer(reason)}
            style={{
                backgroundColor: PAYWALL.surface,
                borderColor: PAYWALL.ring,
                borderRadius: 12,
                borderWidth: 1,
                flex: 1,
                justifyContent: "center",
                minHeight: 40,
                paddingHorizontal: 8,
                paddingVertical: 8,
            }}
            testID={`paywall-cancel-${reason}`}
        >
            <Text className="font-sans-medium text-center text-[13.5px] leading-[18px]" style={{ color: PAYWALL.ink }}>
                {t(LABELS[reason])}
            </Text>
        </Pressable>
    );
}

/** One skippable question after the store sheet is backed out of; the buy button above stays live. */
export function CancelAsk({
    disabled,
    onAnswer,
    onSkip,
    state,
}: {
    disabled: boolean;
    onAnswer: (reason: Reason) => void;
    onSkip: () => void;
    state: CancelAskState;
}) {
    const t = useTranslation();
    if (state === "answered") {
        return (
            <View
                accessibilityLiveRegion="polite"
                style={{ alignItems: "center", flexDirection: "row", gap: 7, paddingTop: 12 }}
                testID="paywall-cancel-thanks"
            >
                <GoodCheck />
                <Text className="font-sans-medium text-[13.5px] leading-[18px]" style={{ color: PAYWALL.ink }}>
                    {t("pro.cancelAsk.thanks")}
                </Text>
            </View>
        );
    }
    return (
        <View onLayout={markAsked} style={{ gap: 8, paddingTop: 12 }} testID="paywall-cancel-ask">
            <View style={{ alignItems: "center", flexDirection: "row", justifyContent: "space-between" }}>
                <Text
                    accessibilityRole="header"
                    className="font-sans-semibold shrink text-[14px] leading-[19px]"
                    style={{ color: PAYWALL.ink }}
                >
                    {t("pro.cancelAsk.question")}
                </Text>
                <Pressable accessibilityRole="button" hitSlop={10} onPress={onSkip} testID="paywall-cancel-skip">
                    <Text className="font-sans-medium text-[13.5px]" style={{ color: PAYWALL.muted }}>
                        {t("pro.cancelAsk.skip")}
                    </Text>
                </Pressable>
            </View>
            <View style={{ flexDirection: "row" }}>
                <Answer disabled={disabled} onAnswer={onAnswer} reason="no_payment_method" />
            </View>
            <View style={{ flexDirection: "row", gap: 8 }}>
                <Answer disabled={disabled} onAnswer={onAnswer} reason="too_expensive" />
                <Answer disabled={disabled} onAnswer={onAnswer} reason="just_looking" />
                <Answer disabled={disabled} onAnswer={onAnswer} reason="something_else" />
            </View>
        </View>
    );
}
