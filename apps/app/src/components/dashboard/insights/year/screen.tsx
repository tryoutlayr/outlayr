import { useMirror } from "@outlayr/shared/lifecycle";
import { useHotkeys } from "@tanstack/react-hotkeys";
import { getRouteApi } from "@tanstack/react-router";
import { useContext } from "react";

import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { LedgerSettingsContext } from "@/lib/ledger-settings";
import { useViewport } from "@/lib/viewport";

import { YearChart } from "./chart";
import { MeasureSelect, MeasureTabs } from "./controls";
import { YearEvidence } from "./evidence";
import { YearLead } from "./lead";
import { headlineOf, yearOf, yearOfSpan } from "./model";
import type { Measure } from "./options";
import { patched, viewOf } from "./search";
import type { YearPatch } from "./search";
import { YearTable } from "./table";

const route = getRouteApi("/_account/_app/insights/year");

const STYLES = `
@media (prefers-reduced-motion: no-preference) {
  [data-year="lead"] {
    animation: year-rise var(--duration-app-press) var(--ease-app-dissolve) both;
  }
  /* A clip wipe, not a dash draw: dash lengths ignore pathLength under the line's non-scaling stroke. */
  [data-year="line"] {
    animation: year-draw var(--duration-app-dissolve) var(--ease-app-slide) both;
  }
  [data-year="dot"] {
    animation: year-dot-in var(--duration-app-dissolve) var(--ease-app-dissolve) both;
    animation-delay: calc(var(--i, 0) * 14ms);
  }
  [data-year="evidence"] {
    animation: year-evidence-in var(--duration-app-dissolve) var(--ease-app-dissolve) both;
  }
}
@keyframes year-rise {
  from {
    opacity: 0;
    transform: translateY(3px);
  }
}
@keyframes year-draw {
  from {
    clip-path: inset(0 100% 0 0);
  }
  to {
    clip-path: inset(0 0 0 0);
  }
}
@keyframes year-dot-in {
  from {
    opacity: 0;
    scale: 0.6;
  }
}
@keyframes year-evidence-in {
  from {
    opacity: 0;
    transform: translateX(16px);
  }
}
@media (max-width: 767px) and (prefers-reduced-motion: no-preference) {
  [data-year="evidence"] {
    animation-name: year-evidence-up;
  }
}
@keyframes year-evidence-up {
  from {
    opacity: 0;
    transform: translateY(24px);
  }
}
`;

function useYearRoute() {
    const search = route.useSearch();
    const navigate = route.useNavigate();
    const view = viewOf(search);
    const go = (patch: YearPatch, replace: boolean) =>
        navigate({
            replace,
            resetScroll: false,
            search: (prev) => patched(prev, patch),
            viewTransition: false,
        });
    return {
        clear: () => go({ selected: null }, true),
        close: () => go({ selected: null }, true),
        select: (month: string | null) => go({ selected: month }, false),
        setMeasure: (measure: Measure) => go({ measure }, true),
        view,
    };
}

export function YearScreen() {
    const { filters, ledger } = useDashboard();
    const { incomeTracking } = useContext(LedgerSettingsContext);
    const { view, clear, close, select, setMeasure } = useYearRoute();
    const phone = useViewport({ below: 48 });
    const year = yearOfSpan(filters.span.key, ledger.today);
    const model = yearOf(ledger, { accounts: filters.accounts }, year);
    const measure: Measure = incomeTracking ? view.measure : "spent";
    const selected =
        view.selected !== null && model.months.some((month) => month.active && month.key === view.selected)
            ? view.selected
            : null;
    useMirror([view.selected, selected], ([raw, valid]) => {
        if (raw !== null && valid === null) {
            clear();
        }
    });
    const fact = headlineOf(model, measure, selected);
    const closeInspector = () => {
        if (selected !== null) {
            close();
        }
    };
    useHotkeys([{ callback: closeInspector, hotkey: "Escape", options: { ignoreInputs: true } }], {
        ignoreDefaultPrevented: true,
    });

    if (fact.kind === "empty") {
        return (
            <>
                <style>{STYLES}</style>
                <div className="flex min-w-0 flex-col pb-6">
                    <YearLead fact={fact} />
                </div>
            </>
        );
    }

    const controls =
        incomeTracking && !phone ? (
            <div className="shrink-0 pt-8 max-md:pt-5">
                <MeasureTabs measure={measure} onChange={setMeasure} />
            </div>
        ) : null;
    const chartAction = phone && incomeTracking ? <MeasureSelect measure={measure} onChange={setMeasure} /> : undefined;

    return (
        <>
            <style>{STYLES}</style>
            <div className="flex min-w-0 items-start gap-4">
                <div className="@container min-w-0 flex-1">
                    <div className="flex min-w-0 flex-wrap items-start justify-between gap-x-5 gap-y-2">
                        <YearLead className="flex-1" fact={fact} phone={phone} />
                        {controls}
                    </div>
                    <YearChart
                        action={chartAction}
                        measure={measure}
                        model={model}
                        onSelect={select}
                        selected={selected}
                    />
                    <YearTable
                        incomeTracking={incomeTracking}
                        onSelect={select}
                        selected={selected}
                        table={model.table}
                        year={year}
                    />
                </div>
                <YearEvidence measure={measure} onClose={closeInspector} selected={selected} />
            </div>
        </>
    );
}
