import { useMirror } from "@outlayr/shared/lifecycle";
import { useHotkeys } from "@tanstack/react-hotkeys";
import { useContext, useState } from "react";
import { useIntlayer } from "react-intlayer";

import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { Button } from "@/components/ui/button";
import { inScope } from "@/lib/dashboard-series-ledger";
import { lastClosedPeriodKey, periodKeyOf, periodOf, shiftPeriodKey } from "@/lib/dashboard-series-period";
import { LedgerSettingsContext } from "@/lib/ledger-settings";

import { useInsightsFormat } from "../format";
import { calendarOf } from "../overview/days";
import type { Daybook } from "../overview/days";
import { useInsightsLayout } from "../use-wide";
import { RecapInspector } from "./inspector";
import { RecapLead } from "./lead";
import { recapOf } from "./model";
import type { Recap } from "./model";
import { RecapOfferFooter } from "./offer-footer";
import { RecapPeriod, useClosedMonth } from "./period";
import { parseSelection, selectionParam } from "./search";
import type { RecapPatch, RecapSelection } from "./search";
import { EmptyMonth, RecapChanges, RecapDaily, RecapStats, RecapTopDays } from "./sections";
import { ShareDialog } from "./share";

const RECAP_STYLES = `
@media (prefers-reduced-motion: no-preference) {
  [data-recap="lead"] { animation: recap-rise var(--duration-app-press) var(--ease-app-dissolve) both; }
  [data-recap="bar"] { transform-origin: 50% 100%; animation: recap-bar var(--duration-app-dissolve) var(--ease-app-dissolve) both; animation-delay: min(160ms, calc(var(--i, 0) * 8ms)); }
  [data-recap="row"] { animation: recap-rise var(--duration-app-dissolve) var(--ease-app-dissolve) both; animation-delay: min(144ms, calc(var(--i, 0) * 24ms)); }
  [data-recap="evidence"] { animation: recap-evidence-in var(--duration-app-dissolve) var(--ease-app-dissolve) both; }
}
@keyframes recap-rise { from { opacity: 0; transform: translateY(3px); } }
@keyframes recap-bar { from { transform: scaleY(0); } }
@keyframes recap-evidence-in { from { opacity: 0; transform: translateX(16px); } }
@media (max-width: 767px) and (prefers-reduced-motion: no-preference) {
  [data-recap="evidence"] { animation-name: recap-evidence-up; }
}
@keyframes recap-evidence-up { from { opacity: 0; transform: translateY(24px); } }
`;

interface RecapScreenProps {
    offer?: boolean;
    onPatch?: (patch: RecapPatch) => void;
    selected?: string | null;
}

const noPatch = () => undefined;

function validSelectionOf(selection: RecapSelection | null, book: Daybook, recap: Recap): RecapSelection | null {
    if (selection === null) {
        return null;
    }
    if (selection.kind === "day") {
        const exists = book.kind !== "year" && book.days.some((day) => day.day === selection.day);
        return exists ? selection : null;
    }
    const known =
        recap.rows.some((row) => row.id === selection.categoryId) ||
        recap.mostChange.some((row) => row.id === selection.categoryId);
    return known ? selection : null;
}

export function RecapScreen({ offer = false, onPatch = noPatch, selected: selectedRaw = null }: RecapScreenProps) {
    const { filters, ledger, setFilters } = useDashboard();
    const { incomeTracking } = useContext(LedgerSettingsContext);
    const copy = useIntlayer("dashboard-insights-recap");
    const fmt = useInsightsFormat(ledger);
    const { phone } = useInsightsLayout();
    const [sharing, setSharing] = useState(false);
    const { atEnd, atStart, month, step } = useClosedMonth();
    const scope = { accounts: filters.accounts };

    useMirror([filters.period.key, month.key], () => {
        if (filters.period.key !== month.key) {
            setFilters({ period: month.key });
        }
    });

    const recap = recapOf(ledger, scope, month);
    const book = calendarOf(ledger, month, scope);
    const prior = periodOf(shiftPeriodKey(month.key, -1), ledger.firstDayOfMonth);
    const priorName = fmt.spanShort(prior);
    const empty = recap.entries === 0;
    const spendingDays = recap.days.filter((day) => day.spent > 0).length;

    const selection = parseSelection(selectedRaw);
    const validSelection = validSelectionOf(selection, book, recap);
    const selectedDay = validSelection?.kind === "day" ? validSelection.day : null;
    const selectedCategory = validSelection?.kind === "category" ? validSelection.categoryId : null;

    useMirror([selectedRaw, validSelection === null], () => {
        if (selectedRaw !== null && validSelection === null) {
            onPatch({ selected: null });
        }
    });

    const closeInspector = () => {
        if (selectedRaw !== null) {
            onPatch({ selected: null });
        }
    };
    useHotkeys([{ callback: closeInspector, hotkey: "Escape", options: { ignoreInputs: true } }], {
        ignoreDefaultPrevented: true,
    });

    const latestClosed = lastClosedPeriodKey(ledger.today, ledger.firstDayOfMonth);
    const inScoped = inScope(scope);
    const latestDay = ledger.spending.rows.reduce<string | null>((latest, row) => {
        if (row.day > ledger.today || !inScoped(row)) {
            return latest;
        }
        if (periodKeyOf(row.day, ledger.firstDayOfMonth) > latestClosed) {
            return latest;
        }
        return latest === null || row.day > latest ? row.day : latest;
    }, null);
    const latestKey = latestDay === null ? null : periodKeyOf(latestDay, ledger.firstDayOfMonth);
    const hasCurrentEntries =
        latestKey === null && ledger.spending.rows.some((row) => row.day <= ledger.today && inScoped(row));
    const latestRecap =
        latestKey !== null && latestKey !== month.key
            ? { key: latestKey, name: fmt.spanShort(periodOf(latestKey, ledger.firstDayOfMonth)) }
            : null;

    const selectDay = (day: string) => onPatch({ selected: selectionParam({ day, kind: "day" }) });
    const selectCategory = (categoryId: string) =>
        onPatch({ selected: selectionParam({ categoryId, kind: "category" }) });

    const shareButton = (
        <Button onClick={() => setSharing(true)} size="sm" type="button" variant="outline">
            {copy.share}
        </Button>
    );

    return (
        <>
            <style>{RECAP_STYLES}</style>
            <div className="flex min-w-0 items-start gap-4">
                <div className="@container min-w-0 flex-1 pb-6">
                    {empty ? (
                        <>
                            <div className="pt-3">
                                <RecapPeriod atEnd={atEnd} atStart={atStart} month={month} step={step} />
                            </div>
                            <EmptyMonth hasCurrentEntries={hasCurrentEntries} latest={latestRecap} month={month} />
                        </>
                    ) : (
                        <>
                            <div className="flex min-w-0 flex-col gap-y-2 @[720px]:flex-row @[720px]:flex-wrap @[720px]:items-start @[720px]:justify-between @[720px]:gap-x-5">
                                <RecapLead
                                    book={book}
                                    className="min-w-0 flex-1"
                                    incomeTracking={incomeTracking}
                                    period={month}
                                    priorName={priorName}
                                    recap={recap}
                                />
                                <div className="flex shrink-0 flex-wrap items-center justify-end gap-2 pt-0 @[720px]:pt-4">
                                    <RecapPeriod atEnd={atEnd} atStart={atStart} month={month} step={step} />
                                    {phone ? null : shareButton}
                                </div>
                            </div>
                            <RecapStats book={book} incomeTracking={incomeTracking} recap={recap} />
                            <RecapDaily
                                action={
                                    phone ? (
                                        shareButton
                                    ) : (
                                        <span className="text-muted-foreground text-app-label">
                                            {copy.daily.spendingDays({ count: spendingDays }).value}
                                        </span>
                                    )
                                }
                                book={book}
                                onSelect={selectDay}
                                selectedDay={selectedDay}
                            />
                            <div className="mt-6 grid min-w-0 grid-cols-1 gap-x-10 gap-y-6 @3xl:grid-cols-2">
                                <RecapTopDays book={book} onSelect={selectDay} selectedDay={selectedDay} />
                                <RecapChanges
                                    onSelect={selectCategory}
                                    priorName={priorName}
                                    recap={recap}
                                    selectedCategory={selectedCategory}
                                />
                            </div>
                        </>
                    )}
                    {offer ? <RecapOfferFooter month={month} /> : null}
                </div>
                <RecapInspector book={book} month={month} onClose={closeInspector} selection={validSelection} />
            </div>
            {sharing && !empty ? (
                <ShareDialog
                    key={JSON.stringify([month.key, filters.accounts])}
                    book={book}
                    monthLabel={fmt.spanName(month)}
                    monthShort={fmt.spanShort(month)}
                    onClose={() => setSharing(false)}
                    recap={recap}
                />
            ) : null}
        </>
    );
}
