import { wallNoon } from "@outlayr/money/ledger-zone";
import { LANGUAGES } from "@outlayr/shared/i18n";
import { useMirror } from "@outlayr/shared/lifecycle";
import { useHotkeys } from "@tanstack/react-hotkeys";
import { useMatch, useNavigate, useSearch } from "@tanstack/react-router";
import { Suspense, useState } from "react";
import type { ReactNode } from "react";
import { useIntlayer, useLocale } from "react-intlayer";

import { useLeftOutText } from "@/components/dashboard/left-out-note";
import { download } from "@/components/dashboard/settings/data/write";
import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { useLedgerCommitter } from "@/components/dashboard/shell/ledger-committer";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import type { Ledger } from "@/lib/dashboard-series-ledger";
import { periodKeyOf } from "@/lib/dashboard-series-period";
import { useTagBooks } from "@/lib/ledger-db";
import { viewTransition } from "@/lib/motion";
import { useViewport } from "@/lib/viewport";

import type { ReportView } from "./card";
import { DeleteDialog, ExportDialog, RenameDialog, SaveDialog, slug } from "./dialogs";
import type { ExportJob } from "./dialogs";
import { EmptyState, NoData } from "./empty";
import { csvOf, entryRows, tableRows, text } from "./export";
import { Library } from "./library";
import { publishLink, removeLink, useSharedLinks } from "./links";
import { buildReport } from "./model";
import type { Definition, Report } from "./model";
import { Pivot } from "./pivot";
import { PrintSheet } from "./print";
import { monthsOf } from "./reading";
import { definitionOf, isBuilding, searchOf } from "./search";
import type { ReportsPatch, ReportsSearch } from "./search";
import { selectedRow } from "./selection";
import type { ReportSelection } from "./selection";
import { canHideAmounts, snapshotOf } from "./share";
import { ShareDialog } from "./share-dialog";
import type { ShareOptions } from "./share-dialog";
import { reportStore, useSavedReports } from "./store";
import type { SavedReport } from "./store";
import { BuilderView, SavedReportView } from "./views";
import { useReportWords } from "./words";
import type { ReportWords } from "./words";

const ROUTE = "/_account/_app/insights/reports";
const PATH = "/insights/reports";
const PRINT_COLUMNS = 6;
const CLEAR_DEFINITION: ReportsPatch = {
    cols: undefined,
    from: undefined,
    last: undefined,
    measure: undefined,
    rows: undefined,
    tags: undefined,
    to: undefined,
};

const STYLES = `
@media (prefers-reduced-motion: no-preference) {
  [data-report="lead"] {
    animation: report-rise var(--duration-app-press) var(--ease-app-dissolve) both;
  }
  [data-report="row"] {
    animation: report-rise var(--duration-app-dissolve) var(--ease-app-dissolve) both;
    animation-delay: min(144ms, calc(var(--i, 0) * 18ms));
  }
  [data-report="bar"] {
    animation: report-bar-in var(--duration-app-dissolve) var(--ease-app-slide) both;
    transform-origin: left center;
  }
  [data-report="evidence"] {
    animation: report-evidence-in var(--duration-app-dissolve) var(--ease-app-slide) both;
  }
}
@keyframes report-rise {
  from {
    opacity: 0;
    transform: translateY(3px);
  }
}
@keyframes report-bar-in {
  from {
    transform: scaleX(0);
  }
}
@keyframes report-evidence-in {
  from {
    opacity: 0;
    transform: translateX(16px);
  }
}
@media (max-width: 767px) and (prefers-reduced-motion: no-preference) {
  [data-report="evidence"] {
    animation-name: report-evidence-up;
  }
}
@keyframes report-evidence-up {
  from {
    opacity: 0;
    transform: translateY(24px);
  }
}
`;

type Modal =
    | { id: string | null; kind: "delete" | "export" | "rename" }
    | { id: string; kind: "share" }
    | { kind: "save"; share: boolean };

type PageState = "library" | "missing" | "report";

const sameDefinition = (a: Definition, b: Definition) =>
    JSON.stringify([searchOf(a), a.accounts]) === JSON.stringify([searchOf(b), b.accounts]);

function pageStateOf(search: ReportsSearch, active: SavedReport | undefined, definitionParams: boolean): PageState {
    if (search.report === undefined && !definitionParams && search.edit === undefined) {
        return "library";
    }
    if (search.report !== undefined && active === undefined && !definitionParams) {
        return "missing";
    }
    return "report";
}

function definitionFor(
    search: ReportsSearch,
    active: SavedReport | undefined,
    definitionParams: boolean,
    context: Parameters<typeof definitionOf>[1],
    accounts: readonly string[]
): Definition {
    if (active !== undefined && search.report !== undefined && !definitionParams) {
        return { ...active.definition, accounts };
    }
    return { ...definitionOf(search, context), accounts };
}

const editingOf = (active: SavedReport | undefined, edit: ReportsSearch["edit"]) =>
    active === undefined ? edit !== "0" : edit === "1";

interface Printing {
    currency: string;
    definition: Definition;
    job: ExportJob;
    name: string;
    prepared: string;
    rangeName: string;
    report: Report;
    scopeName: string;
}

interface CsvInput {
    definition: Definition;
    job: ExportJob;
    leftOutText: (count: number) => string;
    ledger: Ledger;
    report: Report;
    words: ReportWords;
}

function csvOfReport({ definition: target, job, leftOutText, ledger, report: exportReport, words }: CsvInput) {
    const { copy } = words;
    const lastColumn = exportReport.columns.at(-1);
    const names = {
        average: copy.table.average.value,
        columns: exportReport.columns.map((column) => words.columnName(target.columns, column, exportReport.columns)),
        corner: copy.dimensions[target.rows].value,
        rows: exportReport.rows.map((row) => words.rowName(row.label, target.rows)),
        total: copy.table.total.value,
        versus: lastColumn
            ? copy.table.versus({
                  column: words.columnName(target.columns, lastColumn, exportReport.columns),
              }).value
            : "",
    };
    const table = tableRows(exportReport, names, job.averages && target.columns !== "none");
    const categoryNames = new Map(
        ledger.books.categories.filter((row) => row.deletedAt === null).map((row) => [row.localId, row.name ?? ""])
    );
    const entries = job.entries
        ? [
              [],
              ...entryRows(exportReport, {
                  account: (id) => (id === null ? "" : (ledger.accounts.get(id)?.name ?? "")),
                  category: (id) => (id === null ? "" : (categoryNames.get(id) ?? "")),
                  headers: [
                      copy.csv.date.value,
                      copy.csv.description.value,
                      copy.csv.category.value,
                      copy.csv.account.value,
                      copy.csv.type.value,
                      copy.csv.amount.value,
                  ],
                  types: { income: copy.csv.income.value, spending: copy.csv.spending.value },
              }),
          ]
        : [];
    const note = exportReport.leftOut > 0 ? [[text(leftOutText(exportReport.leftOut))]] : [];
    return csvOf([...table, ...note, ...entries]);
}

function PrintedReport({ onDone, printing, words }: { onDone: () => void; printing: Printing; words: ReportWords }) {
    const { copy } = words;
    const leftOutText = useLeftOutText();
    const { definition, report } = printing;
    const grouped = definition.columns !== "none";
    const averageLabel = copy.groupings[definition.columns].average.value;
    return (
        <PrintSheet onDone={onDone} title={printing.job.fileName.replace(/\.pdf$/, "")}>
            <div className="bg-app-bg text-app-ink px-[60px] py-[32px]">
                <header className="border-app-rule border-b pb-3">
                    <h3 className="text-app-title font-semibold">Outlayr</h3>
                </header>
                <div className="pt-3 pb-2">
                    <h1 className="text-app-display min-w-0 font-semibold wrap-anywhere">{printing.name}</h1>
                    <p className="text-app-title text-muted-foreground mt-1.5 min-w-0 leading-5">
                        {printing.rangeName} · {printing.scopeName} · {printing.currency}
                    </p>
                </div>
                <div className="flex min-h-[44px] items-center justify-between gap-3 py-2">
                    <h3 className="text-app-title min-w-0 font-semibold">{copy.table.total}</h3>
                    <span className="dash-figure text-app-title font-medium whitespace-nowrap">
                        {words.measureValue(definition.measure, report.totals.total)}
                    </span>
                </div>
                {report.leftOut > 0 ? (
                    <p className="text-app-danger-text text-app-label pb-2 wrap-anywhere">
                        {leftOutText(report.leftOut)}
                    </p>
                ) : null}
                {Array.from({ length: Math.ceil(report.columns.length / PRINT_COLUMNS) }, (_, index) => {
                    const offset = index * PRINT_COLUMNS;
                    const end = offset + PRINT_COLUMNS;
                    return (
                        <div className={index === 0 ? "" : "mt-4"} key={offset}>
                            <Pivot
                                averages={false}
                                grouping={definition.columns}
                                kind={definition.rows}
                                report={report}
                                slice={{ offset, end }}
                                words={words}
                            />
                        </div>
                    );
                })}
                {printing.job.averages && grouped ? (
                    <div className="border-app-rule flex min-h-[44px] items-center justify-between gap-3 border-t">
                        <h3 className="text-app-title min-w-0 font-semibold">{averageLabel}</h3>
                        <span className="dash-figure text-app-title font-medium whitespace-nowrap">
                            {words.measureValue(definition.measure, report.totals.average)}
                        </span>
                    </div>
                ) : null}
                <div className="border-app-rule text-muted-foreground mt-3 flex items-center justify-between gap-4 border-t pt-3">
                    <span className="text-app-label">{copy.print.prepared({ date: printing.prepared }).value}</span>
                    <span className="text-app-label min-w-0 truncate">{printing.name}</span>
                </div>
            </div>
        </PrintSheet>
    );
}

interface NoDataInput {
    definition: Definition;
    ledger: Ledger;
    rangeName: string;
    tags: readonly { id: string; name: string }[];
    words: ReportWords;
}

function noDataBodyOf({ definition, ledger, rangeName, tags, words }: NoDataInput) {
    const { copy } = words;
    if (definition.accounts.length === 0 && definition.tags.length === 0) {
        return copy.noData.without({ range: rangeName }).value;
    }
    const filterNames = [
        ...definition.accounts.map((id) => ledger.accounts.get(id)?.name ?? ""),
        ...tags.filter((tag) => definition.tags.includes(tag.id)).map((tag) => `#${tag.name}`),
    ];
    return copy.noData.withFilters({ filters: filterNames.join(", "), range: rangeName }).value;
}

const savedFor = <Saved extends { id: string }>(modal: Modal | null, saved: readonly Saved[]) =>
    modal && "id" in modal ? saved.find((each) => each.id === modal.id) : undefined;

const rangeOf = (report: Report, currentKey: string, words: ReportWords) =>
    words.rangeName(monthsOf(report.columns, currentKey));

const scopeNameOf = (accounts: readonly string[], ledger: Ledger, allName: string) => {
    const names = accounts.map((id) => ledger.accounts.get(id)?.name ?? "").filter((name) => name !== "");
    return names.length === 0 ? allName : names.join(", ");
};

const validSelectionOf = (selected: ReportSelection | null, report: Report): ReportSelection | null => {
    if (selected === null) {
        return null;
    }
    if (selectedRow(report, selected) === null) {
        return null;
    }
    if (selected.columnKey !== null && !report.columns.some((column) => column.key === selected.columnKey)) {
        return null;
    }
    return selected;
};

interface SharingInput {
    books: ReturnType<typeof useTagBooks>;
    ledger: Ledger;
    words: ReportWords;
}

/** A link's copy is built here, in the browser, from the ledger the owner is looking at. */
function useSharing({ books, ledger, words }: SharingInput) {
    const { isError, known, links: all, retry } = useSharedLinks();
    const { notify } = useLedgerCommitter();
    const [forgotten, setForgotten] = useState<ReadonlySet<string>>(new Set());
    const links = all.filter((link) => !forgotten.has(link.reportId));
    const linkOf = (id: string) => links.find((each) => each.reportId === id);
    const refused = () => {
        notify({ failed: true, text: words.copy.sharing.failed.value });
    };
    const snapshot = (target: SavedReport, amounts: boolean) =>
        snapshotOf({
            amounts,
            currency: ledger.currency,
            definition: target.definition,
            name: target.name,
            report: buildReport({ books, definition: target.definition, ledger }),
            rowName: (label) => words.rowName(label, target.definition.rows),
        });
    const publish = async (target: SavedReport, { amounts, expires }: ShareOptions) => {
        const report = snapshot(target, amounts);
        if (report === null) {
            throw new Error("This report has no percentages to share");
        }
        await publishLink({ expires, report, reportId: target.id });
    };
    return {
        forget: (ids: readonly string[]) => {
            const remember = () => setForgotten((before) => new Set([...before].filter((id) => !ids.includes(id))));
            setForgotten((before) => new Set([...before, ...ids]));
            Promise.all(ids.map((id) => removeLink(id)))
                .catch(refused)
                .finally(remember);
        },
        isError,
        retry,
        known,
        linkOf,
        links,
        preview: snapshot,
        publish,
    };
}

interface ShareModalProps {
    hideable: boolean;
    now: number;
    onClose: () => void;
    onRevoke: (ids: readonly string[]) => void;
    revoke: {
        body: ReactNode;
        confirming: boolean;
        onCancel: () => void;
        onConfirm: () => void;
    };
    sharing: ReturnType<typeof useSharing>;
    target: SavedReport | undefined;
    words: ReportWords;
}

function LinkStatus({
    sharing,
    requested,
    words,
}: {
    sharing: ReturnType<typeof useSharing>;
    requested: boolean;
    words: ReportWords;
}) {
    const { loadError } = useIntlayer("dashboard-shell");
    if (sharing.isError) {
        return (
            <div className="text-app-label flex flex-wrap items-center gap-2 py-2" role="alert">
                {words.copy.sharing.loadFailed}
                <Button onClick={() => sharing.retry()} size="sm" type="button" variant="outline">
                    {loadError.retry}
                </Button>
            </div>
        );
    }
    return requested && !sharing.known ? (
        <output className="text-app-label py-2">{words.copy.library.loading}</output>
    ) : null;
}

function ShareModal({ hideable, now, onClose, onRevoke, revoke, sharing, target, words }: ShareModalProps) {
    const link = target ? sharing.linkOf(target.id) : undefined;
    return (
        <ShareDialog
            hideable={hideable}
            key={`${target?.id ?? "share"}:${link?.slug ?? "new"}`}
            link={link}
            name={target?.name ?? ""}
            now={now}
            onClose={onClose}
            onPublish={(options) => (target ? sharing.publish(target, options) : Promise.resolve())}
            onRemove={() => target && onRevoke([target.id])}
            // Until the links arrive an existing link reads as off, and publishing would replace it.
            open={target !== undefined && sharing.known}
            preview={(amounts) => (target ? sharing.preview(target, amounts) : null)}
            revoke={revoke}
            words={words}
        />
    );
}

interface ReportModalsProps {
    currentKey: string;
    definition: Definition;
    exportDefinition: Definition;
    exportName: string;
    exportReport: Report;
    ledger: Ledger;
    modal: Modal | null;
    modalReport: SavedReport | undefined;
    onClose: () => void;
    onDelete: () => void;
    onExport: (job: ExportJob) => void;
    onRename: (name: string) => void;
    onSave: (name: string, definition: Definition) => void;
    onRevoke: (ids: readonly string[]) => void;
    printing: Printing | null;
    saveName: string;
    revoking: readonly string[];
    setRevoking: (ids: readonly string[]) => void;
    sharing: ReturnType<typeof useSharing>;
    stopPrinting: () => void;
    words: ReportWords;
}

function ReportModals({
    currentKey,
    definition,
    exportDefinition,
    exportName,
    exportReport,
    ledger,
    modal,
    modalReport,
    onClose,
    onDelete,
    onExport,
    onRename,
    onSave,
    onRevoke,
    printing,
    revoking,
    saveName,
    setRevoking,
    sharing,
    stopPrinting,
    words,
}: ReportModalsProps) {
    const { copy } = words;
    const showing = modal?.kind;
    const shareShown = showing === "share" && modalReport !== undefined && sharing.known;
    const revokingNow = revoking.length > 0;
    let revokeBody: ReactNode = copy.sharing.revokeBody;
    if (revoking.length > 1) {
        revokeBody = copy.sharing.revokeMany({ count: String(revoking.length) });
    }
    return (
        <>
            <SaveDialog
                currentKey={currentKey}
                definition={definition}
                key={showing === "save" ? "save-open" : "save"}
                name={saveName}
                onClose={onClose}
                onSave={onSave}
                open={showing === "save"}
                words={words}
            />
            <RenameDialog
                // Sibling dialogs keyed by the same report id collide, and React leaves the first one mounted.
                key={modalReport ? `rename:${modalReport.id}` : "rename"}
                name={modalReport?.name ?? ""}
                onClose={onClose}
                onRename={onRename}
                open={showing === "rename" && modalReport !== undefined}
                words={words}
            />
            <DeleteDialog
                name={modalReport?.name ?? ""}
                onClose={onClose}
                onDelete={onDelete}
                open={showing === "delete" && modalReport !== undefined}
                words={words}
            />
            <ExportDialog
                columnsName={`${exportReport.columns.length} ${copy.groupings[exportDefinition.columns][exportReport.columns.length === 1 ? "one" : "many"].value}`}
                key={modalReport ? `export:${modalReport.id}` : "export"}
                name={exportName}
                onClose={onClose}
                onExport={onExport}
                open={showing === "export"}
                rangeName={rangeOf(exportReport, currentKey, words)}
                report={exportReport}
                words={words}
            />
            <ShareModal
                hideable={canHideAmounts(exportReport)}
                now={ledger.now}
                onClose={onClose}
                onRevoke={onRevoke}
                revoke={{
                    body: revokeBody,
                    confirming: revokingNow && shareShown,
                    onCancel: () => setRevoking([]),
                    onConfirm: () => {
                        sharing.forget(revoking);
                        setRevoking([]);
                    },
                }}
                sharing={sharing}
                target={showing === "share" ? modalReport : undefined}
                words={words}
            />
            <ConfirmDialog
                action={copy.sharing.revoke}
                body={revokeBody}
                cancel={copy.deleting.cancel}
                onAction={() => {
                    sharing.forget(revoking);
                    setRevoking([]);
                }}
                onOpenChange={(next) => next || setRevoking([])}
                open={revokingNow && !shareShown}
                title={copy.sharing.revokeTitle}
                tone="destructive"
            />
            {printing ? (
                <Suspense fallback={null}>
                    <PrintedReport onDone={stopPrinting} printing={printing} words={words} />
                </Suspense>
            ) : null}
        </>
    );
}

export function ReportsScreen() {
    const { filters, ledger, setFilters } = useDashboard();
    const search: ReportsSearch = useSearch({ from: ROUTE });
    const navigate = useNavigate({ from: PATH });
    const books = useTagBooks();
    const userId = useMatch({ from: "/_account/_app", select: (match) => match.loaderData?.userId });
    const store = reportStore(userId ?? "");
    const saved = useSavedReports(store);
    const words = useReportWords();
    const sharing = useSharing({ books, ledger, words });
    const { copy } = words;
    const { locale } = useLocale();
    const phone = useViewport({ below: 48 });
    const [modal, setModal] = useState<Modal | null>(null);
    const [revoking, setRevoking] = useState<readonly string[]>([]);
    const [printing, setPrinting] = useState<Printing | null>(null);
    const [view, setView] = useState<ReportView>("chart");
    const [selected, setSelected] = useState<ReportSelection | null>(null);
    const [draft, setDraft] = useState<{ id: string; name: string } | null>(null);
    const stopPrinting = () => setPrinting(null);
    const leftOutText = useLeftOutText();

    const currentKey = periodKeyOf(ledger.today, ledger.firstDayOfMonth);
    const earliestKey = periodKeyOf(
        ledger.rows.reduce((first, row) => (row.day < first ? row.day : first), ledger.today),
        ledger.firstDayOfMonth
    );
    const tags = books.tags
        .filter((tag) => tag.deletedAt === null)
        .map((tag) => ({ id: tag.localId, name: tag.name }))
        .toSorted((a, b) => a.name.localeCompare(b.name));
    const accountChoices = Array.from(ledger.accounts, ([id, account]) => ({ id, name: account.name }));
    const context = {
        accounts: filters.accounts,
        currentKey,
        earliestKey,
        tagIds: new Set(tags.map((tag) => tag.id)),
    };
    const defaults = definitionOf({}, context);
    const definitionParams = isBuilding(search);
    const active = saved.find((each) => each.id === search.report);
    const definition = definitionFor(search, active, definitionParams, context, filters.accounts);
    const report = buildReport({ books, definition, ledger });
    const dirty = active !== undefined && !sameDefinition(active.definition, definition);
    const editing = editingOf(active, search.edit);
    const page = pageStateOf(search, active, definitionParams);

    // A saved report link carries only its id, so its account scope is restored into the dashboard filter.
    useMirror([active?.id, definitionParams], () => {
        if (active !== undefined && search.report !== undefined && !definitionParams) {
            setFilters({ accounts: active.definition.accounts });
        }
    });
    useHotkeys(
        [
            {
                callback: () => setSelected(null),
                hotkey: "Escape",
                options: { ignoreInputs: true },
            },
        ],
        { ignoreDefaultPrevented: true }
    );

    const patch = (next: ReportsPatch) =>
        navigate({
            replace: true,
            search: (prev) => ({ ...prev, ...next }),
            viewTransition: viewTransition("dissolve"),
        });
    const build = (next: Definition, reportId?: string) => {
        setFilters({ accounts: next.accounts });
        return patch({ ...searchOf(next), edit: undefined, report: reportId, view: undefined });
    };
    const startReport = (next: Definition) => {
        setFilters({ accounts: next.accounts });
        setSelected(null);
        setDraft(null);
        setView("chart");
        return patch({ ...searchOf(next), edit: undefined, report: undefined, view: undefined });
    };
    const openSaved = (target: SavedReport) => {
        setFilters({ accounts: target.definition.accounts });
        setSelected(null);
        setDraft(null);
        setView("chart");
        patch({ ...CLEAR_DEFINITION, edit: undefined, report: target.id, view: undefined });
    };
    const share = (target: SavedReport) => {
        setModal({ id: target.id, kind: "share" });
    };
    const shareOpen = (current: SavedReport) => {
        if (dirty) {
            store.change(current.id, { definition });
        }
        share({ ...current, definition });
    };
    const open = (id: string) => {
        const target = saved.find((each) => each.id === id);
        if (target) {
            store.change(id, { openedAt: ledger.now });
            openSaved(target);
        }
    };
    const actions = {
        duplicate: (id: string) => {
            const source = saved.find((each) => each.id === id);
            if (source) {
                store.duplicate(id, copy.saved.copy({ name: source.name }).value, ledger.now);
            }
        },
        export: (id: string) => setModal({ id, kind: "export" }),
        open,
        remove: (id: string) => setModal({ id, kind: "delete" }),
        rename: (id: string) => setModal({ id, kind: "rename" }),
        share: (id: string) => {
            const target = saved.find((each) => each.id === id);
            if (target && search.view !== "all" && target.id === active?.id) {
                shareOpen(target);
            } else if (target) {
                share(target);
            }
        },
    };
    const modalReport = savedFor(modal, saved);
    const showing = modal?.kind;
    const exportDefinition = modalReport?.definition ?? definition;
    const exportReport = modalReport ? buildReport({ books, definition: modalReport.definition, ledger }) : report;
    const close = () => setModal(null);
    const goLibrary = () => {
        setSelected(null);
        setDraft(null);
        patch({ ...CLEAR_DEFINITION, edit: undefined, report: undefined, view: undefined });
    };
    const editReport = () => {
        setSelected(null);
        setDraft(null);
        patch({ edit: "1" });
    };
    const cancelBuilder = () => {
        setSelected(null);
        setDraft(null);
        if (active) {
            patch({ ...CLEAR_DEFINITION, edit: undefined, report: active.id, view: undefined });
        } else {
            patch({ ...CLEAR_DEFINITION, edit: undefined, report: undefined, view: undefined });
        }
    };

    const reportName = active?.name ?? words.title(definition);
    const draftKey = active?.id ?? "new";
    const builderName = draft?.id === draftKey ? draft.name : reportName;
    const exportName = modalReport?.name ?? reportName;
    const dateLocale = LANGUAGES[locale].date;
    const preparedFmt = new Intl.DateTimeFormat(dateLocale, {
        day: "numeric",
        month: "short",
        timeZone: "UTC",
        year: "numeric",
    });
    const run = (job: ExportJob) => {
        const target = exportDefinition;
        close();
        if (job.format === "pdf") {
            setPrinting({
                currency: ledger.currency,
                definition: target,
                job,
                name: exportName,
                prepared: preparedFmt.format(wallNoon(ledger.today)),
                rangeName: rangeOf(exportReport, currentKey, words),
                report: exportReport,
                scopeName: scopeNameOf(target.accounts, ledger, copy.accounts.all.value),
            });
            return;
        }
        download(
            job.fileName,
            csvOfReport({ definition: target, job, leftOutText, ledger, report: exportReport, words }),
            "text/csv;charset=utf-8"
        );
    };

    const empty = report.entries === 0;
    const rangeName = rangeOf(report, currentKey, words);
    const totalText = words.measureValue(report.measure, report.totals.total);
    const scopeName = scopeNameOf(definition.accounts, ledger, copy.accounts.all.value);
    const printNow = () =>
        run({
            averages: true,
            entries: false,
            fileName: `outlayr-${slug(reportName)}-${slug(rangeName)}.pdf`,
            format: "pdf",
        });
    const noDataBody = noDataBodyOf({ definition, ledger, rangeName, tags, words });
    const updateDefinition = (next: Definition) => {
        setFilters({ accounts: next.accounts });
        patch({ ...searchOf(next), report: active?.id, view: undefined });
    };
    const noData = (
        <NoData
            body={noDataBody}
            onClear={() => updateDefinition({ ...definition, accounts: [], tags: [] })}
            words={words}
        />
    );
    const saveChanges = () => {
        if (active === undefined) {
            setModal({ kind: "save", share: false });
            return false;
        }
        const name = builderName.trim() || active.name;
        store.change(active.id, { definition, name });
        setFilters({ accounts: definition.accounts });
        setSelected(null);
        setDraft(null);
        patch({ ...CLEAR_DEFINITION, edit: undefined, report: active.id, view: undefined });
        return true;
    };
    const shareReport = () => {
        if (active === undefined) {
            setModal({ kind: "save", share: true });
            return;
        }
        shareOpen(active);
    };
    const newReport = (
        <Button onClick={() => startReport(defaults)} size="sm" type="button" variant="outline">
            {copy.bar.newReport}
        </Button>
    );
    const nameChanged = active !== undefined && builderName.trim() !== active.name;
    const canSave = active === undefined ? !empty : dirty || nameChanged;
    const validSelection = validSelectionOf(selected, report);

    let body: ReactNode;
    if (page === "library") {
        body = (
            <div className="flex min-w-0 flex-1 flex-col pb-6">
                <Library
                    actions={actions}
                    currentKey={currentKey}
                    links={sharing.links}
                    ledger={ledger}
                    newReport={newReport}
                    onForget={setRevoking}
                    onTemplate={startReport}
                    reports={saved}
                    words={words}
                />
            </div>
        );
    } else if (page === "missing") {
        body = (
            <div className="flex min-w-0 flex-1 flex-col pt-3 pb-6">
                <EmptyState
                    action={
                        <Button onClick={goLibrary} size="sm" type="button" variant="outline">
                            {copy.saved.all}
                        </Button>
                    }
                    body={copy.missing.body}
                    title={copy.missing.title}
                />
            </div>
        );
    } else if (editing) {
        body = (
            <BuilderView
                accounts={accountChoices}
                bounds={{ current: currentKey, earliest: earliestKey }}
                canSave={canSave}
                definition={definition}
                empty={empty}
                name={builderName}
                noData={noData}
                onAccounts={(accounts) => updateDefinition({ ...definition, accounts })}
                onCancel={cancelBuilder}
                onName={(name) => setDraft({ id: draftKey, name })}
                onPatch={(next) => patch({ ...next, report: search.report })}
                onSave={saveChanges}
                onView={setView}
                phone={phone}
                rangeName={rangeName}
                report={report}
                saveLabel={active === undefined ? copy.bar.saveReport : copy.bar.update}
                tags={tags}
                totalText={totalText}
                view={view}
                words={words}
            />
        );
    } else {
        body = (
            <SavedReportView
                active={active !== undefined}
                definition={definition}
                empty={empty}
                ledger={ledger}
                noData={noData}
                onBack={goLibrary}
                onCloseInspector={() => setSelected(null)}
                onEdit={editReport}
                onPrint={printNow}
                onSaveReport={() => setModal({ kind: "save", share: false })}
                onSelect={setSelected}
                onShare={shareReport}
                onView={setView}
                rangeName={rangeName}
                report={report}
                reportName={reportName}
                scopeName={scopeName}
                selected={validSelection}
                view={view}
                words={words}
            />
        );
    }

    return (
        <>
            <style>{STYLES}</style>
            <LinkStatus requested={showing === "share"} sharing={sharing} words={words} />
            {body}
            <ReportModals
                currentKey={currentKey}
                definition={definition}
                exportDefinition={exportDefinition}
                exportName={exportName}
                exportReport={exportReport}
                ledger={ledger}
                modal={modal}
                modalReport={modalReport}
                onClose={close}
                onDelete={() => {
                    if (modalReport) {
                        store.remove(modalReport.id);
                        // The link list may still be loading, and removing a link that does not exist is a no-op.
                        sharing.forget([modalReport.id]);
                        if (modalReport.id === search.report) {
                            setSelected(null);
                            patch({ ...CLEAR_DEFINITION, edit: undefined, report: undefined, view: undefined });
                        }
                    }
                    close();
                }}
                onExport={run}
                onRename={(name) => {
                    if (modalReport) {
                        store.change(modalReport.id, { name });
                    }
                    close();
                }}
                onRevoke={setRevoking}
                onSave={(name, chosen) => {
                    const created = store.save(name, chosen, ledger.now);
                    setDraft(null);
                    setModal(modal?.kind === "save" && modal.share ? { id: created.id, kind: "share" } : null);
                    build(chosen, created.id);
                }}
                printing={printing}
                revoking={revoking}
                saveName={builderName}
                setRevoking={setRevoking}
                sharing={sharing}
                stopPrinting={stopPrinting}
                words={words}
            />
        </>
    );
}
