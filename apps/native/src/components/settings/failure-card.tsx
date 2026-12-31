import { AccessibilityInfo } from "react-native";
import Animated, { FadeIn, FadeOut } from "react-native-reanimated";

import { LinkRow } from "@/components/list/list-row";
import type { PageFailure } from "@/hooks/use-page-failure";
import { useMirror } from "@/lib/lifecycle";

import { SettingsCard } from "./settings-card";

/** What went wrong, at the top of the page it went wrong on. Nothing moves focus, hence the announcement. */
export function FailureCard({ failure }: { failure: PageFailure | null }) {
    useMirror([failure], () => {
        if (failure !== null) {
            AccessibilityInfo.announceForAccessibility(`${failure.title}. ${failure.body}`);
        }
    });
    if (failure === null) {
        return null;
    }
    return (
        <Animated.View accessibilityRole="alert" entering={FadeIn.duration(140)} exiting={FadeOut.duration(120)}>
            <SettingsCard>
                <LinkRow destructive detail={failure.body} icon="AlertCircle" title={failure.title} />
            </SettingsCard>
        </Animated.View>
    );
}
