import { Pressable, View } from "react-native";

import { BusyText } from "@/components/busy-text";
import { MONO_LABEL_CLASS } from "@/components/mono-label";
import { Text } from "@/components/text";
import { useLanguage, useTranslation } from "@/i18n/context";
import { openInAppBrowser } from "@/lib/app-handoff";
import { useAuthSession } from "@/lib/auth-session";
import { legalUrl } from "@/lib/legal-url";

import { PAYWALL } from "./paywall-palette";

function LegalDot() {
    return (
        <Text className="text-micro" style={{ color: PAYWALL.muted }}>
            ·
        </Text>
    );
}

export function LegalRow({
    disabled,
    noCloud,
    onRestore,
    restoring,
    wrap = false,
}: {
    disabled: boolean;
    noCloud: boolean;
    onRestore: () => void;
    restoring: boolean;
    /** A narrow wide-layout offer column: wrap inside it instead of drawing over the orange panel. */
    wrap?: boolean;
}) {
    const t = useTranslation();
    const { language } = useLanguage();
    const { accountId } = useAuthSession();
    return (
        <View className="items-center gap-2 px-5 pt-4">
            <View
                className={
                    wrap
                        ? "w-full flex-row flex-wrap items-center justify-center gap-x-4 gap-y-1"
                        : "flex-row items-center justify-center gap-4"
                }
            >
                <Pressable accessibilityRole="button" disabled={disabled} onPress={onRestore} testID="paywall-restore">
                    {restoring ? (
                        <BusyText className={MONO_LABEL_CLASS} color={PAYWALL.ink}>
                            {t("pro.legal.restoring")}
                        </BusyText>
                    ) : (
                        <Text className={MONO_LABEL_CLASS} style={{ color: PAYWALL.ink }}>
                            {t("pro.legal.restore")}
                        </Text>
                    )}
                </Pressable>
                <LegalDot />
                <Pressable accessibilityRole="link" onPress={() => openInAppBrowser(legalUrl("terms", language))}>
                    <Text className={MONO_LABEL_CLASS} style={{ color: PAYWALL.ink }}>
                        {t("pro.legal.terms")}
                    </Text>
                </Pressable>
                <LegalDot />
                <Pressable accessibilityRole="link" onPress={() => openInAppBrowser(legalUrl("privacy", language))}>
                    <Text className={MONO_LABEL_CLASS} style={{ color: PAYWALL.ink }}>
                        {t("pro.legal.privacy")}
                    </Text>
                </Pressable>
            </View>
            {accountId === null && !noCloud ? (
                <Text className="text-micro text-center" style={{ color: PAYWALL.muted }}>
                    {t("pro.legal.guest")}
                </Text>
            ) : null}
        </View>
    );
}
