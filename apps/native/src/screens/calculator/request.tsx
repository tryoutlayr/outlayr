import { Stack } from "expo-router";

import { ContentSheet } from "@/components/content-sheet";
import { useTranslation } from "@/i18n/context";

import { useDetailsOnly } from "./session-store";
import { SharePane } from "./share-pane";

export function CalculatorRequestScreen() {
    const t = useTranslation();
    const detailsOnly = useDetailsOnly();
    const title = detailsOnly ? t("calculator.payment.title") : t("calculator.request.title");
    return (
        <>
            <Stack.Screen options={{ title }} />
            <ContentSheet closePlacement="right" title={title}>
                <SharePane editing />
            </ContentSheet>
        </>
    );
}
