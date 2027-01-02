import ArrowRight01Icon from "@hugeicons-pro/core-stroke-rounded/ArrowRight01Icon";
import { HugeiconsIcon } from "@hugeicons/react-native";
import * as Cause from "effect/Cause";
import { useRouter, useSegments } from "expo-router";
import { Pressable, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Text } from "@/components/text";
import type { Database } from "@/db/client";
import { paywallHref } from "@/domain/paywall-trigger";
import { FREE_ACCOUNTS } from "@/domain/pro-limits";
import { useTranslation } from "@/i18n/context";
import { useWhen } from "@/lib/lifecycle";
import { posthog } from "@/lib/posthog";
import { SILENT } from "@/state/atom-command";
import { dismissRegularsOfferCommand } from "@/state/regulars-offer-commands";
import { useAtomAction } from "@/state/use-atom-action";
import { useColors } from "@/theme/use-colors";

import { HEADER_HEIGHT, LOG_TAB } from "../log-scroll";
import { LogUnfold } from "./log-unfold";

// The list unmounts the row as it scrolls away, and each return would count another view.
let reported = false;

/** One quiet Pro offer between two day groups, closed for good by either answer. */
export function LogRegularsOffer({ db, due }: { db: Database; due: boolean }) {
    const router = useRouter();
    const top = useSafeAreaInsets().top + HEADER_HEIGHT;
    const segments: readonly string[] = useSegments();
    const dismiss = useAtomAction(
        dismissRegularsOfferCommand,
        { onFailure: (cause) => console.warn("[outlayr] closing the regulars offer failed", Cause.squash(cause)) },
        SILENT
    );
    useWhen(due, () => {
        if (!reported) {
            reported = true;
            posthog?.capture("regulars_offer_viewed");
        }
        return undefined;
    });
    return (
        <LogUnfold away={segments[1] !== LOG_TAB} stage={due ? "offer" : null} top={top}>
            {() => (
                <RegularsOfferView
                    onClose={() => {
                        posthog?.capture("regulars_offer_dismissed");
                        dismiss(db);
                    }}
                    onOpen={() => {
                        posthog?.capture("regulars_offer_tapped");
                        dismiss(db);
                        router.push(paywallHref("regular_accounts"));
                    }}
                />
            )}
        </LogUnfold>
    );
}

function RegularsOfferView({ onClose, onOpen }: { onClose: () => void; onOpen: () => void }) {
    const t = useTranslation();
    const colors = useColors();
    return (
        <View className="pt-2">
            <View className="border-border border-y pt-3.5">
                <Text accessibilityRole="header" className="text-foreground text-title font-sans-bold">
                    {t("log.regulars.title", { limit: FREE_ACCOUNTS, used: FREE_ACCOUNTS })}
                </Text>
                <Text className="text-foreground text-body pt-1">{t("log.regulars.body")}</Text>
                <View className="flex-row flex-wrap items-center justify-between gap-x-6">
                    <Pressable
                        accessibilityRole="button"
                        className="min-h-12 flex-row items-center gap-1 active:opacity-60"
                        hitSlop={{ left: 8, right: 8 }}
                        onPress={onOpen}
                        testID="regulars-offer-open"
                    >
                        <Text className="text-tint text-body font-sans-bold shrink">{t("pro.action.see")}</Text>
                        <HugeiconsIcon color={colors.tint} icon={ArrowRight01Icon} size={18} strokeWidth={2.2} />
                    </Pressable>
                    <Pressable
                        accessibilityRole="button"
                        className="min-h-12 justify-center active:opacity-60"
                        hitSlop={{ left: 8, right: 8 }}
                        onPress={onClose}
                        testID="regulars-offer-close"
                    >
                        <Text className="text-foreground text-body font-sans-medium">{t("log.regulars.no")}</Text>
                    </Pressable>
                </View>
            </View>
        </View>
    );
}
