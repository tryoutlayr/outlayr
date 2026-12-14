import { useAtom, useAtomValue } from "@effect/atom-react/Hooks";
import Cancel01Icon from "@hugeicons-pro/core-stroke-rounded/Cancel01Icon";
import { HugeiconsIcon } from "@hugeicons/react-native";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Atom from "effect/reactivity/Atom";
import { Alert } from "panelui-native/components/alert";
import { Pressable } from "react-native";

import { useRevenueCat } from "@/contexts/revenuecat-context";
import { useTranslation } from "@/i18n/context";
import { proTermAtom, UNKNOWN_PRO_TERM } from "@/lib/pro-status";
import { openWebLink } from "@/lib/web-link";
import { useColors } from "@/theme/use-colors";

// Dismissed for this launch only: the store keeps retrying for days, so the next launch asks again.
const dismissedAtom = Atom.make(false).pipe(Atom.keepAlive, Atom.withLabel("log:payment-failed-dismissed"));

export function LogPaymentFailed() {
    const t = useTranslation();
    const colors = useColors();
    const entitlement = useRevenueCat();
    const { fixPaymentUrl } = AsyncResult.getOrElse(
        useAtomValue(proTermAtom(entitlement.kind !== "unconfigured")),
        () => UNKNOWN_PRO_TERM
    );
    const [dismissed, setDismissed] = useAtom(dismissedAtom);
    if (entitlement.kind !== "pro" || fixPaymentUrl === null || dismissed) {
        return null;
    }
    const title = t("settings.proPlan.paymentFailed");
    return (
        <Alert className="my-2 items-center" variant="destructive">
            <Alert.Indicator />
            <Pressable
                accessibilityLabel={title}
                accessibilityRole="link"
                className="flex-1 active:opacity-60"
                onPress={() => openWebLink(fixPaymentUrl)}
            >
                <Alert.Content>
                    <Alert.Title>{title}</Alert.Title>
                </Alert.Content>
            </Pressable>
            <Pressable
                accessibilityLabel={t("common.close")}
                accessibilityRole="button"
                className="active:opacity-60"
                hitSlop={12}
                onPress={() => setDismissed(true)}
            >
                <HugeiconsIcon color={colors.muted} icon={Cancel01Icon} size={16} strokeWidth={2.2} />
            </Pressable>
        </Alert>
    );
}
