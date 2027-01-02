import { useAtomValue } from "@effect/atom-react/Hooks";
import { useFocusEffect } from "expo-router";
import { useId } from "react";
import { AccessibilityInfo } from "react-native";
import Animated, { FadeIn } from "react-native-reanimated";

import { LinkRow } from "@/components/list/list-row";
import { SettingsCard } from "@/components/settings/settings-card";
import { useTranslation } from "@/i18n/context";
import { useMirror, useOnUnmount } from "@/lib/lifecycle";
import { claimConfirmationAtom, endClaimConfirmation, holdClaimConfirmation } from "@/lib/referrals";

/** The month an invite just gave, at the top of the account page until that page is closed. */
export function InviteClaimed() {
    const t = useTranslation();
    const visit = useId();
    const confirmed = useAtomValue(claimConfirmationAtom).shownOn === visit;
    const title = t("referrals.claim.claimed");
    useFocusEffect(() => holdClaimConfirmation(visit));
    useOnUnmount(() => endClaimConfirmation(visit));
    useMirror([confirmed, title], () => {
        if (confirmed) {
            AccessibilityInfo.announceForAccessibility(title);
        }
    });
    if (!confirmed) {
        return null;
    }
    return (
        <Animated.View entering={FadeIn.duration(180)}>
            <SettingsCard>
                <LinkRow icon="CheckmarkCircle02" title={title} />
            </SettingsCard>
        </Animated.View>
    );
}
