import { HugeiconsIcon } from "@hugeicons/react-native";
import type { ReactNode } from "react";
import { Platform, View } from "react-native";
import Animated from "react-native-reanimated";

import { PressScale } from "@/components/press-scale";
import { BIOMETRIC_ICON, useBiometricLock, useBiometricName } from "@/components/settings/biometric-lock";
import type { SettingsIconName } from "@/components/settings/settings-icons";
import { ICON_TINTS, solidIcon } from "@/components/settings/settings-solid-icons";
import { TapMenu } from "@/components/tap-menu";
import { Text } from "@/components/text";
import { cn } from "@/components/tw";
import { useAppSettings, useDisplaySettings } from "@/contexts/display-settings-context";
import { useDatabase } from "@/contexts/local-data-context";
import { useAccessibilityTextSize } from "@/hooks/use-accessibility-text-size";
import { useTranslation } from "@/i18n/context";
import { showDeniedAlert } from "@/lib/notification-denied";
import { useHaptics } from "@/lib/use-haptics";
import { setBoolSettingCommand, setNumberSettingCommand } from "@/state/settings-commands";
import { setRemindersCommand } from "@/state/settings-flow-commands";
import { useAtomAction } from "@/state/use-atom-action";
import { DISSOLVE_MS } from "@/theme/motion";
import { THEME_OPTIONS, themePreferenceForValue } from "@/theme/theme-preference";
import { useColors } from "@/theme/use-colors";
import { useMaterialColors } from "@/theme/use-material-colors";

const DISC = 38;

interface FaceProps {
    icon: SettingsIconName;
    label: string;
    on: boolean;
    tint: keyof typeof ICON_TINTS;
}

function Face({ icon, label, on, tint }: FaceProps) {
    const colors = useColors();
    const m3 = useMaterialColors();
    const largeText = useAccessibilityTextSize();
    const off = Platform.OS === "android" ? m3.outlineVariant : colors.border;
    return (
        <View className={largeText ? "flex-row items-center gap-3 py-1.5" : "min-w-[68px] items-center gap-1.5 py-2.5"}>
            {/* Only a switch dissolves: a new theme's color starts over, under the whole screen's crossfade. */}
            <Animated.View
                className="items-center justify-center rounded-full"
                key={off}
                style={{
                    backgroundColor: on ? ICON_TINTS[tint] : off,
                    height: DISC,
                    transitionDuration: DISSOLVE_MS,
                    transitionProperty: "backgroundColor",
                    width: DISC,
                }}
            >
                <HugeiconsIcon color={on ? "#ffffff" : colors.foreground} icon={solidIcon(icon).glyph} size={20} />
            </Animated.View>
            <Text
                adjustsFontSizeToFit
                className={cn(
                    "font-sans-semibold",
                    largeText ? "text-body shrink" : "text-label text-center",
                    on ? "text-foreground" : "text-muted"
                )}
                minimumFontScale={0.75}
                numberOfLines={1}
            >
                {label}
            </Text>
        </View>
    );
}

function QuickSwitch({ onChange, testID, ...face }: FaceProps & { onChange: (next: boolean) => void; testID: string }) {
    const haptics = useHaptics();
    return (
        <PressScale
            accessibilityLabel={face.label}
            accessibilityRole="switch"
            accessibilityState={{ checked: face.on }}
            onPress={() => {
                haptics("selection");
                onChange(!face.on);
            }}
            testID={testID}
        >
            <Face {...face} />
        </PressScale>
    );
}

/** The theme's menu is as wide as its label, so its slot centers it. */
function Slot({ center = false, children }: { center?: boolean; children: ReactNode }) {
    const largeText = useAccessibilityTextSize();
    return <View className={largeText ? undefined : cn("flex-1", center && "items-center")}>{children}</View>;
}

function ThemeSwitch() {
    const db = useDatabase();
    const t = useTranslation();
    const setNumber = useAtomAction(setNumberSettingCommand);
    const current = themePreferenceForValue(useAppSettings().state.get("colorScheme"));
    const label = t(`settings.colorScheme.${current}`);
    return (
        <TapMenu
            accessibilityLabel={t("settings.section.appearance")}
            accessibilityValue={{ text: label }}
            items={THEME_OPTIONS.map((option) => ({
                id: option.preference,
                label: t(option.label),
                onPress: () => setNumber({ db, key: "colorScheme", value: option.value }),
                state: option.preference === current ? "on" : "off",
            }))}
            testID="quick-theme"
        >
            <Face icon="Moon02" label={label} on={current === "dark"} tint="purple" />
        </TapMenu>
    );
}

/** The four settings changed most, one tap from the top of Settings. Each writes what its row on the page does. */
export function QuickSwitches() {
    const db = useDatabase();
    const t = useTranslation();
    const largeText = useAccessibilityTextSize();
    const lock = useBiometricLock();
    const biometricName = useBiometricName();
    const setBool = useAtomAction(setBoolSettingCommand);
    const setReminders = useAtomAction(setRemindersCommand);
    const { showCents } = useDisplaySettings().state;
    const reminders = useAppSettings().state.get("showNotifications");
    return (
        // Without the key they keep their stacked widths when the text gets smaller, as `AreaTilePair` does.
        <View
            className={cn("bg-settings-card mt-2 rounded-[20px]", largeText ? "px-3 py-2" : "flex-row px-1")}
            key={largeText ? "stacked" : "row"}
            style={{ borderCurve: "continuous" }}
        >
            <Slot>
                <QuickSwitch
                    icon={BIOMETRIC_ICON}
                    label={biometricName ?? t("settings.home.quick.fingerprint")}
                    on={lock.on}
                    onChange={lock.setOn}
                    testID="quick-lock"
                    tint="green"
                />
            </Slot>
            <Slot center>
                <ThemeSwitch />
            </Slot>
            <Slot>
                <QuickSwitch
                    icon="Bell"
                    label={t("settings.home.quick.reminder")}
                    on={reminders}
                    onChange={(next) => setReminders({ db, next, onDenied: showDeniedAlert })}
                    testID="quick-reminder"
                    tint="red"
                />
            </Slot>
            <Slot>
                <QuickSwitch
                    icon="DollarCircle"
                    label={t("settings.home.quick.cents")}
                    on={showCents}
                    onChange={(next) => setBool({ db, key: "showCents", value: next })}
                    testID="quick-cents"
                    tint="blue"
                />
            </Slot>
        </View>
    );
}
