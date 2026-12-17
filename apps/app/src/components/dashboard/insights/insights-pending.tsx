import { useIntlayer } from "react-intlayer";

import { Sampled, useSample } from "@/components/dashboard/shell/sampled";

import { BreakdownScreen } from "./breakdown/screen";
import { CashFlowScreen } from "./flow/screen";
import { OverviewScreen } from "./overview/screen";
import { RecapScreen } from "./recap/screen";
import { ReportsScreen } from "./reports/screen";
import { InsightsShell } from "./shell/shell";
import { useInsightsLayout } from "./use-wide";
import { YearScreen } from "./year/screen";

const SCREENS = {
    breakdown: BreakdownScreen,
    "cash-flow": CashFlowScreen,
    recap: RecapScreen,
    reports: ReportsScreen,
    year: YearScreen,
};

const isScreen = (tab: string): tab is keyof typeof SCREENS => Object.hasOwn(SCREENS, tab);

export function InsightsPending() {
    const { loadingLabel } = useIntlayer("dashboard");
    const sample = useSample();
    const { tab } = useInsightsLayout();
    const Screen = isScreen(tab) ? SCREENS[tab] : OverviewScreen;
    return (
        <Sampled label={loadingLabel.value} sample={sample}>
            <InsightsShell>
                <Screen />
            </InsightsShell>
        </Sampled>
    );
}
