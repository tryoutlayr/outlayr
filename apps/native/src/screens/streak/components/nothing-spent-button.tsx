import Tick02Icon from "@hugeicons-pro/core-stroke-rounded/Tick02Icon";
import { HugeiconsIcon } from "@hugeicons/react-native";
import { Button } from "panelui-native/components/button";

import { useDatabase } from "@/contexts/local-data-context";
import { dayNumberKey } from "@/domain/streak";
import { useTranslation } from "@/i18n/context";
import { useHaptics } from "@/lib/use-haptics";
import { setNothingSpentCommand } from "@/state/streak-commands";
import { useAtomCommand } from "@/state/use-atom-command";
import { useColors } from "@/theme/use-colors";

interface NothingSpentButtonProps {
    confirmed: boolean;
    /** From `dayNumber`. */
    day: number;
    surface: "log" | "streak";
    today: boolean;
}

/** Says that a day without entries is complete. A second tap takes it back. */
export function NothingSpentButton({ confirmed, day, surface, today }: NothingSpentButtonProps) {
    const db = useDatabase();
    const t = useTranslation();
    const colors = useColors();
    const haptics = useHaptics();
    const setNothingSpent = useAtomCommand(setNothingSpentCommand);

    const toggle = async () => {
        const result = await setNothingSpent({
            confirmed: !confirmed,
            day: dayNumberKey(day),
            db,
            from: { surface, today },
        });
        if (!confirmed && result._tag === "Success") {
            haptics("success");
        }
    };

    return (
        <Button
            accessibilityHint={t(confirmed ? "streak.nothing.undo" : "streak.nothing.hint")}
            accessibilityLabel={t("streak.nothing")}
            accessibilityState={{ selected: confirmed }}
            className="rounded-full px-3.5"
            hitSlop={6}
            onPress={toggle}
            size="sm"
            testID="nothing-spent"
            variant={confirmed ? "outline" : "secondary"}
        >
            {confirmed ? <HugeiconsIcon color={colors.income} icon={Tick02Icon} size={15} strokeWidth={2.4} /> : null}
            {t("streak.nothing")}
        </Button>
    );
}
