import { useContext, useSyncExternalStore } from "react";

import { LedgerSettingsContext } from "./ledger-settings";

const REDUCE = "(prefers-reduced-motion: reduce)";

function subscribe(onChange: () => void) {
    const query = window.matchMedia(REDUCE);
    query.addEventListener("change", onChange);
    return () => query.removeEventListener("change", onChange);
}

interface ChartMotion {
    animationDuration?: number;
    domainDuration?: number;
}

const ANIMATED: ChartMotion = {};
const STATIC: ChartMotion = { animationDuration: 0, domainDuration: 0 };

/**
 * Spread last onto a PanelUI Plot, AreaChart or BarChart. Static when the ledger's
 * animated charts setting is off or the OS asks for reduced motion; otherwise empty,
 * so each chart keeps its own durations. The server render is static.
 */
export function useChartMotion(): ChartMotion {
    const { animatedCharts } = useContext(LedgerSettingsContext);
    const reduced = useSyncExternalStore(
        subscribe,
        () => window.matchMedia(REDUCE).matches,
        () => true
    );
    return animatedCharts && !reduced ? ANIMATED : STATIC;
}
