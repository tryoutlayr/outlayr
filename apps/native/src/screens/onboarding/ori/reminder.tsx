import * as AsyncResult from "effect/reactivity/AsyncResult";
import { Image } from "expo-image";
import { ScrollView, View } from "react-native";
import Animated, { useReducedMotion } from "react-native-reanimated";

import appIcon from "@/assets/images/app-icon-previews/default.png";
import { riseEntering } from "@/components/first-run-motion";
import { OriScene } from "@/components/ori-step/ori-scene";
import { OriStep } from "@/components/ori-step/ori-step";
import { Text } from "@/components/text";
import { useDisplaySettings } from "@/contexts/display-settings-context";
import { oriProgress } from "@/domain/onboarding-steps";
import { formatTimeOfDay, REMINDER_EVENING, reminderTime } from "@/domain/reminder";
import { useLanguage, useTranslation } from "@/i18n/context";
import { useHaptics } from "@/lib/use-haptics";
import { askForReminderCommand } from "@/state/onboarding-commands";
import { useReopening } from "@/state/onboarding-reopen";
import { useAtomCommand } from "@/state/use-atom-command";

import { useSavePicks } from "./use-save-picks";

const EVENING = reminderTime(REMINDER_EVENING, { hour: 20, minute: 0 });
const ORI_WIDTH = 216;

export function OriReminder() {
    const t = useTranslation();
    const { language } = useLanguage();
    const haptics = useHaptics();
    const reduced = useReducedMotion();
    const reopening = useReopening();
    const { use24Hour } = useDisplaySettings().state;
    const { busy, error, save } = useSavePicks("/onboarding/analytics");
    const askReminder = useAtomCommand(askForReminderCommand);
    const time = formatTimeOfDay(EVENING, use24Hour, language);

    const accept = () =>
        save(async () => {
            const asked = await askReminder(undefined);
            // An unreadable permission keeps the choice, as the receipt plan does: saving the plan settles it.
            const refused =
                AsyncResult.isSuccess(asked) && (asked.value === "denied" || asked.value === "undetermined");
            if (!refused) {
                haptics("success");
            }
            return { reminder: !refused };
        });

    return (
        <OriStep
            action={{
                disabled: busy,
                label: t("onboarding.ori.reminder.action", { time }),
                onPress: accept,
            }}
            body={t("onboarding.ori.reminder.body")}
            error={error}
            progress={oriProgress("reminder")}
            skip={{ label: t("aiConsent.notNow"), onPress: () => save(() => ({ reminder: false })) }}
            staggered
            title={t("onboarding.ori.reminder.title")}
            tone="brand"
        >
            <ScrollView
                alwaysBounceVertical={false}
                className="-mx-6 flex-1"
                contentContainerClassName="grow items-center justify-center gap-3 px-6 pb-2"
            >
                <OriScene scene="notifications" width={ORI_WIDTH} />
                <Animated.View
                    className="bg-fr-on-brand w-full flex-row items-center gap-3 rounded-[22px] p-4"
                    entering={riseEntering(6, reduced, reopening)}
                >
                    <Image source={appIcon} style={{ borderRadius: 9, height: 38, width: 38 }} />
                    <View className="flex-1">
                        <View className="flex-row justify-between gap-2">
                            <Text className="font-sans-semibold text-subtitle text-fr-brand-ink">Outlayr</Text>
                            <Text className="text-footnote text-fr-brand-ink">{time}</Text>
                        </View>
                        <Text className="text-subtitle text-fr-brand-ink leading-snug">
                            {t("reminder.daily.first")}
                        </Text>
                    </View>
                </Animated.View>
            </ScrollView>
        </OriStep>
    );
}
