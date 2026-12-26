import { ScopeChip } from "@/components/scope-chip";
import { Text } from "@/components/text";
import { useTranslation } from "@/i18n/context";

import type { WindowStepper as WindowStepperBase } from "./window-stepper";

export const WindowStepper: typeof WindowStepperBase = ({ actions, canStepBack, canStepForward, onAction, title }) => {
    const t = useTranslation();
    if (!canStepBack && !canStepForward) {
        return <Text className="font-sans-medium text-foreground text-caption py-1.5">{title}</Text>;
    }
    return (
        <ScopeChip
            accessibilityLabel={t("insights.window.shown")}
            actions={actions}
            onAction={onAction}
            title={title}
        />
    );
};
