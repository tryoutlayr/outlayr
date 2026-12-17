import type { ReactNode } from "react";

import { Button } from "@/components/ui/button";
import type { Ledger } from "@/lib/dashboard-series-ledger";

import { Headline, HeadlineFigure } from "../shell/headline";
import { ReportResults } from "./card";
import type { ReportView } from "./card";
import { ReportInspector } from "./evidence";
import { ReportHeadline } from "./lead";
import type { Definition, Report, TagBooks } from "./model";
import type { ReportsPatch } from "./search";
import { SegmentedTabs } from "./segmented";
import type { ReportSelection } from "./selection";
import { ReportBuilder } from "./toolbar";
import type { ReportWords } from "./words";

interface Choice {
    id: string;
    name: string;
}

function ViewSwitch({
    onView,
    value,
    words,
}: {
    onView: (view: ReportView) => void;
    value: ReportView;
    words: ReportWords;
}) {
    const { copy } = words;
    return (
        <SegmentedTabs
            ariaLabel={copy.results.view.value}
            onChange={(next) => {
                if (next === "chart" || next === "pivot") {
                    onView(next);
                }
            }}
            options={[
                { label: copy.results.chart, value: "chart" },
                { label: copy.table.pivot, value: "pivot" },
            ]}
            value={value}
        />
    );
}

interface BuilderViewProps {
    accounts: readonly Choice[];
    bounds: { current: string; earliest: string };
    canSave: boolean;
    definition: Definition;
    empty: boolean;
    name: string;
    noData: ReactNode;
    onAccounts: (ids: string[]) => void;
    onCancel: () => void;
    onName: (name: string) => void;
    onPatch: (patch: ReportsPatch) => void;
    onSave: () => void;
    onView: (view: ReportView) => void;
    phone: boolean;
    rangeName: string;
    report: Report;
    saveLabel: ReactNode;
    tags: readonly Choice[];
    totalText: string;
    view: ReportView;
    words: ReportWords;
}

/** The builder: settings in the left column and the live chart or pivot on the right. */
export function BuilderView({
    accounts,
    bounds,
    canSave,
    definition,
    empty,
    name,
    noData,
    onAccounts,
    onCancel,
    onName,
    onPatch,
    onSave,
    onView,
    phone,
    rangeName,
    report,
    saveLabel,
    tags,
    totalText,
    view,
    words,
}: BuilderViewProps) {
    const { copy } = words;
    const actions = (
        <div className="flex shrink-0 flex-wrap items-center justify-end gap-2">
            <Button onClick={onCancel} size="sm" type="button" variant="ghost">
                {copy.saving.cancel}
            </Button>
            <Button disabled={!canSave} onClick={onSave} size="sm" type="button" variant="outline">
                {saveLabel}
            </Button>
        </div>
    );
    return (
        <div className="flex min-w-0 flex-col pt-2 pb-6">
            <div className="flex min-w-0 flex-wrap items-start justify-between gap-x-4 gap-y-2">
                <Headline
                    className="min-w-0 flex-1 pt-5 pb-3 max-md:pt-3"
                    support={copy.builder.deck}
                    title={copy.builder.title}
                />
                {phone ? null : <div className="pt-9">{actions}</div>}
            </div>
            <div className="@container min-w-0">
                <div className="grid min-w-0 gap-8 @2xl:grid-cols-[296px_minmax(0,1fr)] @2xl:gap-11">
                    <ReportBuilder
                        accounts={accounts}
                        bounds={bounds}
                        definition={definition}
                        name={name}
                        onAccounts={onAccounts}
                        onName={onName}
                        onPatch={onPatch}
                        tags={tags}
                        words={words}
                    />
                    <div className="min-w-0">
                        <div className="flex min-h-[54px] items-center justify-between gap-3">
                            <h3 className="text-app-title min-w-0 font-semibold">{copy.builder.preview}</h3>
                            <ViewSwitch onView={onView} value={view} words={words} />
                        </div>
                        <ReportResults
                            arrangement={definition}
                            compact
                            empty={empty}
                            noData={noData}
                            report={report}
                            view={view}
                            words={words}
                        />
                        {empty ? null : (
                            <div className="border-app-rule text-app-label mt-1 flex items-center justify-between gap-3 border-t pt-4">
                                <span className="text-muted-foreground min-w-0 truncate">{rangeName}</span>
                                <span className="flex shrink-0 items-baseline gap-1.5">
                                    <HeadlineFigure>{totalText}</HeadlineFigure>
                                    <span>{copy.table.total}</span>
                                </span>
                            </div>
                        )}
                    </div>
                </div>
            </div>
            {phone ? (
                <div className="border-app-rule mt-4 flex items-center justify-end border-t pt-4">{actions}</div>
            ) : null}
        </div>
    );
}

interface SavedReportViewProps {
    active: boolean;
    books: TagBooks;
    definition: Definition;
    empty: boolean;
    ledger: Ledger;
    noData: ReactNode;
    onBack: () => void;
    onCloseInspector: () => void;
    onEdit: () => void;
    onPrint: () => void;
    onSaveReport: () => void;
    onSelect: (selection: ReportSelection | null) => void;
    onShare: () => void;
    onView: (view: ReportView) => void;
    rangeName: string;
    report: Report;
    reportName: string;
    scopeName: string;
    selected: ReportSelection | null;
    totalText: string;
    view: ReportView;
    words: ReportWords;
}

/** A saved report: its name and actions, the data sentence, then its chart or pivot with evidence. */
export function SavedReportView({
    active,
    books,
    definition,
    empty,
    ledger,
    noData,
    onBack,
    onCloseInspector,
    onEdit,
    onPrint,
    onSaveReport,
    onSelect,
    onShare,
    onView,
    rangeName,
    report,
    reportName,
    scopeName,
    selected,
    totalText,
    view,
    words,
}: SavedReportViewProps) {
    const { copy } = words;
    return (
        <div className="flex min-w-0 flex-col pt-2 pb-6">
            <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-4 gap-y-2">
                <h2 className="text-app-heading min-w-0 flex-1 font-semibold wrap-anywhere">{reportName}</h2>
                <div className="flex flex-wrap items-center justify-end gap-2">
                    {active ? (
                        <Button onClick={onEdit} size="sm" type="button" variant="outline">
                            {copy.bar.edit}
                        </Button>
                    ) : (
                        <Button disabled={empty} onClick={onSaveReport} size="sm" type="button" variant="outline">
                            {copy.bar.saveReport}
                        </Button>
                    )}
                    <Button disabled={empty} onClick={onPrint} size="sm" type="button" variant="outline">
                        {copy.results.print}
                    </Button>
                    <Button disabled={empty} onClick={onShare} size="sm" type="button" variant="outline">
                        {copy.bar.share}
                    </Button>
                </div>
            </div>
            {empty ? (
                <div className="pt-5" />
            ) : (
                <ReportHeadline
                    arrangement={definition}
                    report={report}
                    support={`${rangeName} · ${scopeName}`}
                    words={words}
                />
            )}
            <div className="flex flex-wrap items-center justify-between gap-3 pb-[18px]">
                <div className="flex min-w-0 flex-wrap items-center gap-2">
                    <Button
                        className="text-app-label h-8 gap-1 px-2 font-normal"
                        onClick={onBack}
                        size="sm"
                        type="button"
                        variant="ghost"
                    >
                        <span aria-hidden>‹</span>
                        {copy.saved.back}
                    </Button>
                    {empty ? null : (
                        <span className="text-app-label inline-flex items-baseline gap-1">
                            <HeadlineFigure>{totalText}</HeadlineFigure>
                        </span>
                    )}
                </div>
                <ViewSwitch onView={onView} value={view} words={words} />
            </div>
            <div className="flex min-w-0 items-start gap-4">
                <div className="@container min-w-0 flex-1">
                    <ReportResults
                        arrangement={definition}
                        empty={empty}
                        noData={noData}
                        onSelect={onSelect}
                        report={report}
                        selected={selected}
                        view={view}
                        words={words}
                    />
                </div>
                <ReportInspector
                    books={books}
                    definition={definition}
                    ledger={ledger}
                    onClose={onCloseInspector}
                    report={report}
                    selection={selected}
                    words={words}
                />
            </div>
        </div>
    );
}
