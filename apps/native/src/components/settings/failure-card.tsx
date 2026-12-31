import { useRef } from "react";
import { AccessibilityInfo } from "react-native";
import type { ViewInstance } from "react-native";
import Animated, { FadeIn, FadeOut } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { LinkRow } from "@/components/list/list-row";
import type { PageFailure } from "@/hooks/use-page-failure";
import { useMirror } from "@/lib/lifecycle";
import { notifyFailure } from "@/lib/notify";

import { SettingsCard } from "./settings-card";

/** What went wrong, at the top of the page it went wrong on. Nothing moves focus, hence the announcement. */
export function FailureCard({ failure }: { failure: PageFailure | null }) {
    const card = useRef<ViewInstance>(null);
    const { top } = useSafeAreaInsets();
    useMirror([failure], () => {
        if (failure !== null) {
            AccessibilityInfo.announceForAccessibility(`${failure.title}. ${failure.body}`);
        }
    });
    if (failure === null) {
        return null;
    }
    // Far down a long list the card lands above the screen, so a notice says it too.
    const noticeWhenScrolledPast = () =>
        card.current?.measureInWindow((_x, y) => {
            if (y < top) {
                notifyFailure(failure);
            }
        });
    return (
        <Animated.View
            accessibilityRole="alert"
            entering={FadeIn.duration(140)}
            exiting={FadeOut.duration(120)}
            onLayout={noticeWhenScrolledPast}
            ref={card}
        >
            <SettingsCard>
                <LinkRow destructive detail={failure.body} icon="AlertCircle" title={failure.title} />
            </SettingsCard>
        </Animated.View>
    );
}
