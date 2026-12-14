import { Stack } from "expo-router";

import { useTranslation } from "@/i18n/context";

import { useDetailsOnly } from "./session-store";
import { SharePane } from "./share-pane";
import { CalculatorSheet } from "./sheet-body";

export function CalculatorRequestScreen() {
    const t = useTranslation();
    const detailsOnly = useDetailsOnly();
    const title = detailsOnly ? t("calculator.payment.title") : t("calculator.request.title");
    return (
        <>
            <Stack.Screen options={{ title }} />
            <CalculatorSheet title={title}>
                <SharePane editing />
            </CalculatorSheet>
        </>
    );
}
