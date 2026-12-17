import Add01Icon from "@hugeicons/core-free-icons/Add01Icon";
import { useMirror } from "@outlayr/shared/lifecycle";
import { useHotkeys } from "@tanstack/react-hotkeys";
import { useSearch } from "@tanstack/react-router";
import { useContext, useRef } from "react";
import type { ReactNode } from "react";
import { useIntlayer } from "react-intlayer";

import { useAccountFlows } from "@/components/dashboard/accounts/flows";
import { Glyph } from "@/components/dashboard/accounts/glyph";
import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { Button } from "@/components/ui/button";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { periodKindOf } from "@/lib/dashboard-series-period";
import { LedgerSettingsContext } from "@/lib/ledger-settings";
import { cn } from "@/lib/utils";

import { usualSpend } from "../answers";
import { useInsightsFormat } from "../format";
import { useCategoryLabel } from "../overview/format";
import { useCategoryColors } from "../shell/colors";
import { CONTROL } from "../shell/control";
import { Drill } from "./drill";
import { useFlowDates } from "./format";
import { FlowInspector } from "./inspector";
import { FlowLead } from "./lead";
import { categoryHistoryOf, drillOf, headlineOf, runningNetOf, waterfallOf } from "./model";
import { RunningNetChart } from "./net-chart";
import { BetweenPanel, CategoryPanel, HistoryPanel } from "./panels";
import type { FlowSelection, CashFlowSearch, FlowPatch, FlowView } from "./search";
import { parseSelection, selectionParam, viewOf } from "./search";
import { FLOW_STYLES } from "./styles";
import { WaterfallChart } from "./waterfall-chart";

function Controls({
    className,
    incomeTracking,
    onView,
    value,
}: {
    className?: string;
    incomeTracking: boolean;
    onView: (view: FlowView) => void;
    value: FlowView;
}) {
    const copy = useIntlayer("dashboard-insights-flow").view;
    const options = incomeTracking
        ? [
              { label: copy.net.value, value: "net" as const },
              { label: copy.waterfall.value, value: "waterfall" as const },
          ]
        : [
              { label: copy.spend.value, value: "net" as const },
              { label: copy.category.value, value: "waterfall" as const },
          ];
    const active = options.find((option) => option.value === value)?.label ?? options[0]?.label ?? "";
    return (
        <div className={cn("shrink-0", className)}>
            <Select
                items={options}
                onValueChange={(next) => {
                    if (next === "net" || next === "waterfall") {
                        onView(next);
                    }
                }}
                value={value}
            >
                <SelectTrigger aria-label={copy.label.value} className={CONTROL}>
                    <SelectValue placeholder={active}>{active}</SelectValue>
                </SelectTrigger>
                <SelectContent align="end">
                    {options.map((option) => (
                        <SelectItem key={option.value} value={option.value}>
                            {option.label}
                        </SelectItem>
                    ))}
                </SelectContent>
            </Select>
        </div>
    );
}

function EmptyFlow() {
    const copy = useIntlayer("dashboard-insights-flow");
    const { open } = useAccountFlows();
    return (
        <Empty className="py-10">
            <EmptyHeader>
                <EmptyTitle className="text-app-body text-app-ink font-medium">{copy.empty.title}</EmptyTitle>
                <EmptyDescription className="text-app-label text-app-muted max-w-96">
                    {copy.empty.line}
                </EmptyDescription>
            </EmptyHeader>
            <EmptyContent className="mt-0 flex-row flex-wrap justify-center">
                <Button onClick={() => open({ kind: "entry" })} size="sm" type="button" variant="outline">
                    <Glyph icon={Add01Icon} size={16} />
                    {copy.empty.add}
                </Button>
            </EmptyContent>
        </Empty>
    );
}

function validSelectionOf(
    selection: FlowSelection | null,
    flow: ReturnType<typeof runningNetOf>,
    ledger: ReturnType<typeof useDashboard>["ledger"]
): FlowSelection | null {
    if (selection === null) {
        return null;
    }
    if (selection.kind === "day") {
        return flow.days.some((day) => day.day === selection.day) ? selection : null;
    }
    if (selection.kind === "bar") {
        return selection;
    }
    if (selection.kind === "category") {
        return ledger.categories.has(selection.categoryId) ? selection : null;
    }
    return null;
}

function selectedBarKeyOf(selection: FlowSelection | null) {
    if (selection?.kind === "category") {
        return `category:${selection.categoryId}`;
    }
    if (selection?.kind === "bar") {
        return selection.bar;
    }
    return null;
}

function focusedCategoryOf(selection: FlowSelection | null, flow: ReturnType<typeof runningNetOf>) {
    if (selection?.kind === "category") {
        return selection.categoryId;
    }
    if (selection?.kind === "day") {
        const day = flow.days.find((each) => each.day === selection.day);
        if (day?.topCategoryId != null) {
            return day.topCategoryId;
        }
    }
    return flow.categories.find((category) => category.amount > 0)?.id ?? flow.categories[0]?.id ?? null;
}

function Flow({ onPatch, selectedRaw }: { onPatch: (patch: FlowPatch) => void; selectedRaw: string | null }) {
    const { filters, ledger } = useDashboard();
    const { incomeTracking } = useContext(LedgerSettingsContext);
    const copy = useIntlayer("dashboard-insights-flow");
    const fmt = useInsightsFormat(ledger);
    const dates = useFlowDates();
    const categoryColor = useCategoryColors();
    const categoryLabel = useCategoryLabel();
    const { accounts, span } = filters;
    const scope = { accounts };
    const search: CashFlowSearch = useSearch({ strict: false });
    const view = viewOf(search);
    const flow = runningNetOf(ledger, span, scope);
    const waterfall = waterfallOf(ledger, span, scope, incomeTracking);
    const usual = usualSpend(ledger, span, scope);
    const fact = headlineOf(flow, { incomeTracking, usual: usual?.byCategory ?? null, view });
    const selection = parseSelection(selectedRaw);
    const validSelection = validSelectionOf(selection, flow, ledger);
    const focusedId = focusedCategoryOf(validSelection, flow);
    const budgeted = accounts.length === 0 && (periodKindOf(span.key) ?? "month") === "month";
    const focusedDrill = focusedId === null ? null : drillOf(ledger, span, scope, focusedId, budgeted);
    const focusedName = focusedId === null ? "" : categoryLabel(focusedId);
    const focusedColor = focusedId === null ? "var(--color-app-muted)" : categoryColor(focusedId);
    const history =
        focusedId === null || view !== "waterfall" ? null : categoryHistoryOf(ledger, span, scope, focusedId, 5);
    const usualAmount = focusedId === null ? null : (usual?.byCategory.get(focusedId) ?? null);
    const historyDelta = focusedDrill === null || usualAmount === null ? null : focusedDrill.spent - usualAmount;
    let historyNote: string = copy.history.period.value;
    if (historyDelta !== null) {
        if (historyDelta > 0) {
            historyNote = copy.history.over({ amount: fmt.whole(historyDelta) }).value;
        } else if (historyDelta < 0) {
            historyNote = copy.history.under({ amount: fmt.whole(Math.abs(historyDelta)) }).value;
        } else {
            historyNote = copy.history.same.value;
        }
    }
    const entriesLabel = (count: number) =>
        count === 1 ? copy.entries.one.value : copy.entries.many({ count: String(count) }).value;

    const close = () => {
        if (selectedRaw !== null) {
            onPatch({ selected: null });
        }
    };
    useHotkeys([{ callback: close, hotkey: "Escape", options: { ignoreInputs: true } }], {
        ignoreDefaultPrevented: true,
    });
    useMirror([selectedRaw, validSelection === null], () => {
        if (selectedRaw !== null && validSelection === null) {
            onPatch({ selected: null });
        }
    });

    const selectedBarKey = selectedBarKeyOf(validSelection);

    const changeView = (next: FlowView) => {
        if (next === view) {
            return;
        }
        const carried = validSelection?.kind === "category" ? selectionParam(validSelection) : null;
        onPatch({ selected: carried, view: next });
    };
    const selectDay = (day: string) => {
        onPatch({ selected: selectionParam({ day, kind: "day" }) });
    };
    const openDrill = (categoryId: string, merchant?: string | null) => {
        onPatch({
            category: categoryId,
            selected:
                merchant === null || merchant === undefined
                    ? null
                    : selectionParam({ kind: "merchant", name: merchant }),
        });
    };

    const incomeName = (() => {
        const names = [
            ...new Set(
                flow.deposits
                    .flatMap((group) => group.sources.map((source) => categoryLabel(source.id) || source.name))
                    .filter((name) => name !== "")
            ),
        ];
        if (names.length === 1) {
            return names[0] ?? copy.hub.income.value;
        }
        return copy.hub.income.value;
    })();

    let content: ReactNode;
    if (fact.kind === "empty") {
        content = <EmptyFlow />;
    } else if (view === "waterfall") {
        content = (
            <>
                <WaterfallChart
                    activeLabel={incomeTracking ? copy.chart.waterfallLabel.value : copy.chart.categoryLabel.value}
                    categoryColor={categoryColor}
                    categoryName={categoryLabel}
                    flow={waterfall}
                    formatAmount={fmt.whole}
                    formatSigned={fmt.signedWhole}
                    hint={copy.chart.stepHint.value}
                    incomeLabel={incomeTracking ? incomeName : copy.hub.income.value}
                    keptLabel={copy.kept.value}
                    onClose={close}
                    onSelect={(bar) => {
                        if (bar.categoryId !== null) {
                            onPatch({ selected: selectionParam({ kind: "category", categoryId: bar.categoryId }) });
                        } else if (bar.kind !== "kept") {
                            onPatch({
                                selected: selectionParam({
                                    kind: "bar",
                                    bar: bar.kind === "category" ? "other" : bar.kind,
                                }),
                            });
                        }
                    }}
                    otherLabel={copy.everythingElse.value}
                    selectedKey={selectedBarKey}
                    spentLabel={copy.hub.spent.value}
                />
                <div className="border-app-rule mt-5 grid min-w-0 grid-cols-1 gap-x-10 gap-y-8 border-t pt-2 @[700px]:grid-cols-2">
                    {focusedId === null || focusedDrill === null ? (
                        <div />
                    ) : (
                        <CategoryPanel
                            categoryId={focusedId}
                            color={focusedColor}
                            drill={focusedDrill}
                            entriesLabel={entriesLabel}
                            onView={(categoryId) => openDrill(categoryId)}
                            title={focusedName}
                        />
                    )}
                    {history === null || focusedId === null ? null : (
                        <div className="hidden min-w-0 @[700px]:block">
                            <HistoryPanel
                                color={focusedColor}
                                history={history}
                                note={historyNote}
                                title={copy.history.title({ category: focusedName }).value}
                            />
                        </div>
                    )}
                </div>
            </>
        );
    } else {
        content = (
            <>
                <RunningNetChart
                    activeLabel={incomeTracking ? copy.chart.netLabel.value : copy.chart.spendLabel.value}
                    categoryColor={categoryColor}
                    entriesLabel={entriesLabel}
                    flow={flow}
                    formatAmount={fmt.whole}
                    formatDate={fmt.date}
                    formatSigned={fmt.signedWhole}
                    hint={copy.chart.dayHint.value}
                    incomeTracking={incomeTracking}
                    onClose={close}
                    onSelect={selectDay}
                    selectedDay={validSelection?.kind === "day" ? validSelection.day : null}
                />
                <div className="border-app-rule mt-5 grid min-w-0 grid-cols-1 gap-x-10 gap-y-8 border-t pt-2 @[700px]:grid-cols-2">
                    <BetweenPanel
                        flow={flow}
                        formatAmount={fmt.whole}
                        formatRange={dates.range}
                        formatSigned={fmt.signedWhole}
                        incomeTracking={incomeTracking}
                        periodLabel={fmt.spanShort(span)}
                    />
                    {focusedId === null || focusedDrill === null ? (
                        <div />
                    ) : (
                        <CategoryPanel
                            categoryId={focusedId}
                            color={focusedColor}
                            drill={focusedDrill}
                            entriesLabel={entriesLabel}
                            onView={(categoryId) => openDrill(categoryId)}
                            title={focusedName}
                        />
                    )}
                </div>
            </>
        );
    }

    return (
        <div className="flex min-w-0 items-start gap-4">
            <div className="@container min-w-0 flex-1">
                <div className="flex min-w-0 flex-wrap items-end justify-between gap-x-5 gap-y-1">
                    <FlowLead fact={fact} span={span} />
                    <Controls
                        className="pb-6 max-md:pb-4"
                        incomeTracking={incomeTracking}
                        onView={changeView}
                        value={view}
                    />
                </div>
                {content}
            </div>
            <FlowInspector
                incomeTracking={incomeTracking}
                flow={flow}
                onClose={close}
                onOpenDrill={openDrill}
                selection={validSelection}
            />
        </div>
    );
}

function withStyles(node: ReactNode) {
    return (
        <>
            <style>{FLOW_STYLES}</style>
            {node}
        </>
    );
}

interface CashFlowScreenProps {
    onPatch?: (patch: FlowPatch) => void;
    selected?: string | null;
}

const noPatch = () => undefined;

export function CashFlowScreen({ onPatch = noPatch, selected = null }: CashFlowScreenProps) {
    const { filters } = useDashboard();
    const pendingCategory = useRef<string | null>(null);
    const { category } = filters;
    useMirror([category], () => {
        if (category !== null) {
            return;
        }
        const id = pendingCategory.current;
        if (id === null) {
            return;
        }
        pendingCategory.current = null;
        const escaped = CSS.escape(id);
        const target =
            document.querySelector<HTMLElement>(`[data-flow-opener="${escaped}"]`) ??
            document.querySelector<HTMLElement>(`[data-flow-category="${escaped}"]`);
        target?.focus({ preventScroll: true });
    });
    const merchantSelection = parseSelection(selected);
    if (category !== null) {
        return withStyles(
            <Drill
                categoryId={category}
                merchant={merchantSelection?.kind === "merchant" ? merchantSelection.name : null}
                onBack={() => {
                    pendingCategory.current = category;
                    onPatch({ category: null, selected: null });
                }}
                onClearMerchant={() => {
                    if (selected !== null) {
                        onPatch({ selected: null });
                    }
                }}
                onSelectMerchant={(name) => onPatch({ selected: selectionParam({ kind: "merchant", name }) })}
            />
        );
    }
    return withStyles(<Flow onPatch={onPatch} selectedRaw={selected} />);
}
