import { Image } from "expo-image";
import type { ImageRequireSource } from "react-native";
import Animated, {
    useAnimatedStyle,
    useReducedMotion,
    useSharedValue,
    withDelay,
    withSpring,
} from "react-native-reanimated";

import aiGlasses from "@/assets/images/ori/ai-glasses.webp";
import cardHoldDark from "@/assets/images/ori/card-hold-dark.webp";
import cardHold from "@/assets/images/ori/card-hold.webp";
import celebrate from "@/assets/images/ori/celebrate.webp";
import notifications from "@/assets/images/ori/notifications.webp";
import peekDark from "@/assets/images/ori/peek-dark.webp";
import peek from "@/assets/images/ori/peek.webp";
import subscriptions from "@/assets/images/ori/subscriptions.webp";
import welcome from "@/assets/images/ori/welcome.webp";
import { useOnMount } from "@/lib/lifecycle";
import { useReopened } from "@/state/onboarding-reopen";
import { SPRING } from "@/theme/motion";
import { useIsDark } from "@/theme/use-is-dark";

/** Width over height, so a scene can be sized before its image decodes. */
export const SCENE_ASPECT = {
    "ai-glasses": 840 / 781,
    celebrate: 743 / 840,
    notifications: 840 / 682,
    subscriptions: 828 / 840,
    welcome: 840 / 797,
} as const;

const SCENES = { "ai-glasses": aiGlasses, celebrate, notifications, subscriptions, welcome } as const satisfies Record<
    keyof typeof SCENE_ASPECT,
    ImageRequireSource
>;

const ENTER_DELAY_MS = 140;
const HOLD_WIDTH = 92;

/** Ori standing on the brand ground, which is the same in both schemes, so each scene needs one picture. */
export function OriScene({
    delay = ENTER_DELAY_MS,
    scene,
    width,
}: {
    delay?: number;
    scene: keyof typeof SCENES;
    width: number;
}) {
    const reduced = useReducedMotion();
    const reopened = useReopened();
    const enter = useSharedValue(reduced || reopened ? 1 : 0);
    useOnMount(() => {
        enter.set(withDelay(delay, withSpring(1, SPRING.settle)));
    });
    const style = useAnimatedStyle(() => ({
        opacity: Math.min(1, enter.get() * 2),
        transform: [{ translateY: (1 - enter.get()) * 36 }, { scale: 0.9 + enter.get() * 0.1 }],
    }));
    return (
        <Animated.View pointerEvents="none" style={[{ transformOrigin: "bottom" }, style]}>
            <Image source={SCENES[scene]} style={{ height: width / SCENE_ASPECT[scene], width }} />
        </Animated.View>
    );
}

// Where the hidden edge runs in each picture, as a fraction of it. Her paws are drawn past the edge.
const PEEK = { aspect: 840 / 683, edgeY: 0.878 } as const;
const HOLD = { aspect: 840 / 791, edgeX: 0.848, edgeY: 0.732 } as const;

function usePopUp(from: number) {
    const reduced = useReducedMotion();
    const reopened = useReopened();
    const enter = useSharedValue(reduced || reopened ? 1 : 0);
    useOnMount(() => {
        enter.set(withSpring(1, SPRING.settle));
    });
    return useAnimatedStyle(() => ({
        opacity: Math.min(1, enter.get() * 2.5),
        transform: [{ translateY: (1 - enter.get()) * from }],
    }));
}

/** Looks over the top edge of the box this is placed in, which must come before her so her paws rest on it. */
export function OriPeek({ width }: { width: number }) {
    const dark = useIsDark();
    const height = width / PEEK.aspect;
    const style = usePopUp(height * 0.3);
    return (
        <Animated.View
            pointerEvents="none"
            style={[{ alignSelf: "center", position: "absolute", top: -height * PEEK.edgeY }, style]}
        >
            <Image source={dark ? peekDark : peek} style={{ height, width }} />
        </Animated.View>
    );
}

/** Hugs the top right corner of the card this is placed in. */
export function OriHold() {
    const dark = useIsDark();
    const height = HOLD_WIDTH / HOLD.aspect;
    const style = usePopUp(height * 0.25);
    return (
        <Animated.View
            pointerEvents="none"
            style={[{ position: "absolute", right: -HOLD_WIDTH * (1 - HOLD.edgeX), top: -height * HOLD.edgeY }, style]}
        >
            <Image source={dark ? cardHoldDark : cardHold} style={{ height, width: HOLD_WIDTH }} />
        </Animated.View>
    );
}
