import { ContentSheet } from "@/components/content-sheet";
import { useTranslation } from "@/i18n/context";

import { SharePane } from "./share-pane";

export function CalculatorShareScreen() {
    const t = useTranslation();
    return (
        <ContentSheet closePlacement="right" title={t("calculator.action.share")}>
            <SharePane editing={false} />
        </ContentSheet>
    );
}
