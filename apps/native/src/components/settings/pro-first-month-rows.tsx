import { useAtomValue } from "@effect/atom-react/Hooks";
import ArrowRight01Icon from "@hugeicons-pro/core-stroke-rounded/ArrowRight01Icon";
import { HugeiconsIcon } from "@hugeicons/react-native";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { useRef, useState } from "react";
import { Alert, Platform, Pressable, View } from "react-native";

import { Text } from "@/components/text";
import { cn } from "@/components/tw";
import { useRevenueCat } from "@/contexts/revenuecat-context";
import { useNow } from "@/data/use-now";
import { formatSentenceDate } from "@/domain/dates";
import { NO_PLANS } from "@/domain/pro-plans";
import type { ProSetupRow } from "@/domain/pro-setup";
import { inSetupWindow } from "@/domain/pro-setup";
import { useLanguage, useTranslation } from "@/i18n/context";
import { useAuthSession } from "@/lib/auth-session";
import { paywallPlansAtom } from "@/lib/paywall-plans";
import { posthog } from "@/lib/posthog";
import { proTermAtom, UNKNOWN_PRO_TERM } from "@/lib/pro-status";
import { DEVICE_STORE } from "@/screens/paywall/use-paywall-flow";
import {
    PRO_SETUP_TITLE,
    setupValueOf,
    useProSetupStepPress,
    useProSetupSteps,
} from "@/screens/paywall/use-pro-setup-steps";
import { SILENT } from "@/state/atom-command";
import { buyPlanCommand } from "@/state/settings-flow-commands";
import { useAtomAction } from "@/state/use-atom-action";
import { useColors } from "@/theme/use-colors";

const ROW = "border-border flex-row items-center gap-3 border-b py-3.5";

function SetupRow({ onPress, row }: { onPress: () => void; row: ProSetupRow }) {
    const t = useTranslation();
    const colors = useColors();
    return (
        <Pressable accessibilityRole="button" className={cn(ROW, "active:opacity-60")} onPress={onPress}>
            <Text className="text-body text-foreground flex-1">{t(PRO_SETUP_TITLE[row.step])}</Text>
            <Text className="text-muted text-subtitle">{setupValueOf(row, t)}</Text>
            <HugeiconsIcon color={colors.subtle} icon={ArrowRight01Icon} size={16} strokeWidth={2.2} />
        </Pressable>
    );
}

/** Month one's open steps and the annual-to-monthly switch, inside the plan section. */
export function ProFirstMonthRows() {
    const t = useTranslation();
    const { language } = useLanguage();
    const colors = useColors();
    const entitlement = useRevenueCat();
    const { accountId, billingId } = useAuthSession();
    const now = useNow();
    const term = AsyncResult.getOrElse(
        useAtomValue(proTermAtom(entitlement.kind !== "unconfigured")),
        () => UNKNOWN_PRO_TERM
    );
    const plans = AsyncResult.getOrElse(
        useAtomValue(paywallPlansAtom({ accountId: billingId, attempt: 0 })),
        () => NO_PLANS
    );
    const steps = useProSetupSteps(term.banking).filter((row) => !row.done);
    const press = useProSetupStepPress("settings");
    const [busy, setBusy] = useState(false);
    const [switchedOn, setSwitchedOn] = useState<number | null>(null);
    const startedOn = useRef(0);
    const buy = useAtomAction(
        buyPlanCommand,
        {
            onFailure: () => Alert.alert(t("pro.failedBody")),
            onSettled: () => setBusy(false),
            onSuccess: ({ outcome }) => {
                posthog?.capture("plan_switch_monthly", { outcome });
                if (outcome === "pro") {
                    setSwitchedOn(startedOn.current);
                    return;
                }
                if (outcome !== "cancelled") {
                    Alert.alert(t("pro.failedBody"));
                }
            },
        },
        SILENT
    );

    const tier = term.plan?.tier;
    const monthly =
        tier === "pro" || tier === "pro_banking" ? plans[tier].find((plan) => plan.period === "monthly") : undefined;
    const renewsOn = term.status?.kind === "renews" || term.status?.kind === "trial" ? term.status.on : null;
    const switched = switchedOn !== null;
    const switchable =
        switched ||
        (term.plan?.period === "annual" &&
            (tier === "pro" || tier === "pro_banking") &&
            renewsOn !== null &&
            term.store === DEVICE_STORE &&
            monthly !== undefined);

    const switchToMonthly = () => {
        if (monthly === undefined || busy || switched) {
            return;
        }
        startedOn.current = renewsOn?.getTime() ?? now;
        setBusy(true);
        buy({
            accountId,
            billingId,
            offer: monthly.offer,
            option:
                Platform.OS === "android"
                    ? (monthly.offer.product.subscriptionOptions?.find((option) => option.isBasePlan) ?? null)
                    : null,
            replaces: term.paidProductId ?? term.productId,
        });
    };

    const visible = steps.length > 0 && inSetupWindow(term.since, now);
    if (!visible && !switchable) {
        return null;
    }
    const date = formatSentenceDate(new Date(switchedOn ?? renewsOn?.getTime() ?? now), language);
    return (
        <>
            {steps.map((row) => (
                <SetupRow key={row.step} onPress={() => press(row.step)} row={row} />
            ))}
            {switchable ? (
                <Pressable
                    accessibilityRole="button"
                    accessibilityState={{ disabled: busy || switched }}
                    className={cn(ROW, "active:opacity-60", (busy || switched) && "opacity-50")}
                    disabled={busy || switched}
                    onPress={switchToMonthly}
                >
                    <View className="flex-1">
                        <Text className="text-body text-foreground">{t("pro.setup.switch")}</Text>
                        <Text className="text-muted text-subtitle">
                            {switched
                                ? t("pro.setup.switchMonthlyFrom", { date })
                                : t("pro.setup.switchFrom", { date })}
                        </Text>
                    </View>
                    {monthly === undefined ? null : (
                        <Text className="text-muted text-subtitle">
                            {t("pro.setup.switchPrice", { price: monthly.priceString })}
                        </Text>
                    )}
                    {switched ? null : (
                        <HugeiconsIcon color={colors.subtle} icon={ArrowRight01Icon} size={16} strokeWidth={2.2} />
                    )}
                </Pressable>
            ) : null}
        </>
    );
}
