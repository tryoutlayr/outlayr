import { useTranslation } from "@/i18n/context";

import { SharePane } from "./share-pane";
import { CalculatorSheet } from "./sheet-body";

export function CalculatorShareScreen() {
    const t = useTranslation();
    return (
        <CalculatorSheet title={t("calculator.action.share")}>
            <SharePane editing={false} />
        </CalculatorSheet>
    );
}
