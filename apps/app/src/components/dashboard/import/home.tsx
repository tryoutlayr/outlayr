import ArrowRight01Icon from "@hugeicons/core-free-icons/ArrowRight01Icon";
import Upload04Icon from "@hugeicons/core-free-icons/Upload04Icon";
import { useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import type { ReactNode } from "react";
import { useIntlayer } from "react-intlayer";
import { toast } from "sonner";

import { Glyph } from "@/components/dashboard/accounts/glyph";
import { ROW_WRAP } from "@/components/dashboard/recurring/row-style";
import { SuggestDialog } from "@/components/dashboard/settings/about/suggest";
import { Button } from "@/components/ui/button";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { viewTransition } from "@/lib/motion";
import { cn } from "@/lib/utils";

import { useRowsEnter } from "../use-rows-enter";
import { useDraft } from "./draft";
import { handOff, kindOf, routeOf } from "./hand-off";
import { HistoryView } from "./history";
import { RecordLine, useRecordDay } from "./history-detail";
import { NotionDialog, useExportUpload, useNotion, useNotionAllowed } from "./notion";
import { FilePicker, ImportBar, ImportPage, SourceTile, useFileDrop } from "./parts";
import { IMPORT_ROW, importRowStyle } from "./row-motion";
import { useImportHistory } from "./store";
import type { ImportRecord, ImportSource } from "./store";
import { useDraftStore, useImportReconcile, useImportStore } from "./undo";

type Tab = "history" | "new";

const RECENT = 10;
const READABLE = /\.(?:csv|tsv|txt|pdf|mmbackup|xlsx|fydb|json)$/i;
const ZIP = /\.zip$/i;
const ACCEPT =
    ".csv,.tsv,.txt,.pdf,.mmbackup,.xlsx,.fydb,.json,.zip,text/csv,text/tab-separated-values,text/plain,application/pdf,application/json,application/zip";

const APP_ROUTE = {
    bluecoins: "/import/bluecoins",
    churupitos: "/import/churupitos",
    moneyManager: "/import/money-manager",
    moneyPro: "/import/money-pro",
    tuCaja: "/import/tu-caja",
} as const;

function useOpenFile() {
    const navigate = useNavigate();
    const { history, home } = useIntlayer("dashboard-import");
    const notionAllowed = useNotionAllowed();
    const upload = useExportUpload(() => {
        const id = toast.error(home.notionArchiveTitle.value, {
            action: { label: history.dismiss.value, onClick: () => toast.dismiss(id) },
            description: home.notionArchiveBody.value,
        });
    });
    const unsupported = () => {
        const id = toast.error(home.unsupportedTitle.value, {
            action: { label: history.dismiss.value, onClick: () => toast.dismiss(id) },
            description: home.unsupportedBody.value,
        });
    };
    return (file: File, source: ImportSource | null = null) => {
        if (ZIP.test(file.name)) {
            if (notionAllowed) {
                void upload(file);
            } else {
                unsupported();
            }
            return;
        }
        if (!READABLE.test(file.name) && file.type !== "text/csv" && file.type !== "application/pdf") {
            unsupported();
            return;
        }
        handOff(file);
        const to = routeOf(file, source);
        void navigate(
            to === "/import/file"
                ? { search: { kind: kindOf(file) }, to, viewTransition: viewTransition("push-left") }
                : { to, viewTransition: viewTransition("push-left") }
        );
    };
}

export function ImportTabs({ count, onTab, tab }: { count: number; onTab: (tab: Tab) => void; tab: Tab }) {
    const { tabs } = useIntlayer("dashboard-import");
    return (
        <Tabs
            className="w-full min-w-0"
            onValueChange={(value) => onTab(value === "history" ? "history" : "new")}
            value={tab}
        >
            <TabsList className="h-11 w-full max-sm:h-auto! sm:h-10">
                <TabsTrigger className="text-app-label max-sm:min-h-11" value="new">
                    {tabs.newImport}
                </TabsTrigger>
                <TabsTrigger className="text-app-label max-sm:min-h-11" value="history">
                    {tabs.history}
                    <span className="text-muted-foreground text-app-caption font-mono font-normal tabular-nums">
                        {count}
                    </span>
                </TabsTrigger>
            </TabsList>
        </Tabs>
    );
}

function SourceRow({
    hint,
    last,
    onClick,
    over = false,
    source,
    title,
}: {
    hint: ReactNode;
    last: ReactNode;
    onClick: () => void;
    over?: boolean;
    source: ImportSource;
    title: ReactNode;
}) {
    return (
        <li data-source={source}>
            <button
                className={cn(
                    "hover:bg-app-hover focus-visible:ring-app-tint/60 rounded-app-sm flex min-h-[68px] w-full min-w-0 items-center gap-3 px-1 py-3 text-start transition-colors outline-none focus-visible:ring-2 focus-visible:ring-inset",
                    over && "bg-app-fill rounded-app-lg ring-primary ring-2"
                )}
                onClick={onClick}
                type="button"
            >
                <SourceTile size="sm" source={source} />
                <span className="min-w-0 flex-1">
                    <b className="text-app-body text-app-ink block leading-5 font-medium wrap-break-word">{title}</b>
                    <small className="text-muted-foreground text-app-label block leading-5 wrap-break-word">
                        {hint}
                    </small>
                </span>
                {last ? (
                    <span className="dash-figure text-app-label text-muted-foreground flex-none max-sm:hidden">
                        {last}
                    </span>
                ) : null}
                <Glyph className="text-muted-foreground flex-none" icon={ArrowRight01Icon} size={16} />
            </button>
        </li>
    );
}

function SourceGroup({ action, children, title }: { action?: ReactNode; children: ReactNode; title: ReactNode }) {
    return (
        <section className="flex min-w-0 flex-col">
            <div className="flex h-9 items-center justify-between gap-2">
                <h2 className="text-app-title leading-6 font-semibold">{title}</h2>
                {action}
            </div>
            <ul className="divide-app-rule border-app-rule divide-y border-b">{children}</ul>
        </section>
    );
}

function DropTarget({ onChoose, over }: { onChoose: (file: File) => void; over: boolean }) {
    const { home } = useIntlayer("dashboard-import");
    return (
        <div
            className={cn(
                "rounded-app-lg flex items-center gap-4 border border-dashed px-4 py-4 transition-colors sm:px-6 sm:py-5",
                over ? "border-primary" : "border-app-strong"
            )}
        >
            <Glyph className="text-app-ink hidden flex-none sm:block" icon={Upload04Icon} size={28} />
            <div className="min-w-0 flex-1">
                <b className="text-app-body text-app-ink block leading-5 font-medium">
                    <span className="sm:hidden">{over ? home.release : home.dropShortTitle}</span>
                    <span className="max-sm:hidden">{over ? home.release : home.dropTitle}</span>
                </b>
                <span className="text-muted-foreground text-app-label block leading-5">
                    <span className="sm:hidden">{home.dropShortHint}</span>
                    <span className="max-sm:hidden">{home.dropHint}</span>
                </span>
            </div>
            {over ? null : (
                <FilePicker accept={ACCEPT} onFile={onChoose}>
                    {(open) => (
                        <Button className="flex-none max-sm:min-h-11" onClick={open} type="button" variant="default">
                            {home.chooseFile}
                        </Button>
                    )}
                </FilePicker>
            )}
        </div>
    );
}

function NewImportButton({ onClick }: { onClick: () => void }) {
    const { history } = useIntlayer("dashboard-import");
    return (
        <Button className="max-sm:hidden" onClick={onClick} type="button" variant="default">
            {history.newImport}
        </Button>
    );
}

function EmptyHistory() {
    const { history } = useIntlayer("dashboard-import");
    return (
        <div className="flex flex-1 flex-col items-center justify-center gap-1.5 px-4 py-20 text-center">
            <b className="text-app-body text-app-ink font-medium">{history.noImports}</b>
            <span className="text-app-label text-muted-foreground">{history.noImportsHint}</span>
        </div>
    );
}

function ResumeNotice({ draft }: { draft: { id: string; name: string; source: "csv" | "pdf" | "notion" } }) {
    const navigate = useNavigate();
    const { home } = useIntlayer("dashboard-import");
    const store = useDraftStore();
    const stopped = store !== null && (store.pending(draft.id) !== null || store.pendingLost(draft.id));
    return (
        <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2">
            <div className="min-w-0 flex-1">
                <b className="text-app-body text-app-ink block leading-5 font-medium wrap-anywhere">
                    {home.resumeTitle({ file: draft.name })}
                </b>
                <span className="text-app-label text-muted-foreground block leading-5">
                    {stopped ? home.resumeStopped : home.resumeDraft}
                </span>
            </div>
            <Button
                className="max-sm:min-h-11"
                onClick={() =>
                    navigate({
                        search: { kind: draft.source === "pdf" ? "pdf" : "csv" },
                        to: "/import/file",
                        viewTransition: viewTransition("push-left"),
                    })
                }
                size="sm"
                type="button"
                variant="outline"
            >
                {home.resume}
            </Button>
        </div>
    );
}

export function ImportHome({
    notionReturn,
    onTab,
    tab,
}: {
    /** Back from Notion's consent screen, so the database picker opens on its own. */
    notionReturn: boolean;
    onTab: (tab: Tab) => void;
    tab: Tab;
}) {
    const navigate = useNavigate();
    const { history, home, sources } = useIntlayer("dashboard-import");
    const store = useImportStore();
    const records = useImportHistory(store);
    useImportReconcile(store, records);
    const draftStore = useDraftStore();
    const { draft } = useDraft(draftStore);
    const notionAllowed = useNotionAllowed();
    const notion = useNotion();
    const [notionOpen, setNotionOpen] = useState(notionReturn && notionAllowed);
    const [suggesting, setSuggesting] = useState(false);
    const openFile = useOpenFile();
    // Money Pro reports can have the same extension as a bank statement.
    const drop = useFileDrop((file, target) =>
        openFile(file, target instanceof Element && target.closest('[data-source="moneyPro"]') ? "moneyPro" : null)
    );
    const overMoneyPro = drop.over && drop.overSource === "moneyPro";
    const pageOver = drop.over && !overMoneyPro;

    const last = new Map<ImportSource, ImportRecord>();
    for (const record of records) {
        if (record.undoneAt === null && !last.has(record.source)) {
            last.set(record.source, record);
        }
    }
    const recordDay = useRecordDay();
    const rowsEnter = useRowsEnter();
    const lastOf = (source: ImportSource) => {
        const record = last.get(source);
        return record ? recordDay.short(record.at) : null;
    };

    const openFilePage = (kind: "csv" | "pdf") =>
        navigate({
            search: { kind },
            to: "/import/file",
            viewTransition: viewTransition("push-left"),
        });

    const workspace = notion.sources.data?.workspaceName ?? null;
    let notionHint: ReactNode = sources.notionHint;
    if (notion.connected) {
        notionHint = workspace ? sources.notionConnected({ name: workspace }) : sources.notionConnectedPlain;
    }

    const files: readonly { hint: ReactNode; source: ImportSource; title: ReactNode }[] = [
        { hint: sources.csvHint, source: "csv", title: sources.csv },
        { hint: sources.pdfHint, source: "pdf", title: sources.pdf },
        ...(notionAllowed ? [{ hint: notionHint, source: "notion" as const, title: sources.notion }] : []),
    ];
    const apps: readonly { hint: ReactNode; source: ImportSource; title: ReactNode }[] = [
        { hint: sources.moneyManagerHint, source: "moneyManager", title: sources.moneyManager },
        { hint: sources.tuCajaHint, source: "tuCaja", title: sources.tuCaja },
        { hint: sources.churupitosHint, source: "churupitos", title: sources.churupitos },
        { hint: sources.bluecoinsHint, source: "bluecoins", title: sources.bluecoins },
        {
            hint: overMoneyPro ? home.releaseReport : sources.moneyProHint,
            source: "moneyPro",
            title: sources.moneyPro,
        },
    ];

    const choose = (source: ImportSource) => {
        if (source === "notion") {
            setNotionOpen(true);
            return;
        }
        if (source === "csv" || source === "pdf") {
            openFilePage(source);
            return;
        }
        navigate({ to: APP_ROUTE[source], viewTransition: viewTransition("push-left") });
    };

    if (tab === "history") {
        return (
            <ImportPage>
                <ImportBar>
                    <NewImportButton onClick={() => onTab("new")} />
                </ImportBar>
                <ImportTabs count={records.length} onTab={onTab} tab={tab} />
                {records.length > 0 && store ? <HistoryView records={records} store={store} /> : <EmptyHistory />}
            </ImportPage>
        );
    }

    const resumable =
        draft !== null &&
        (draft.step === "match" || draft.step === "resolve" || draft.step === "review") &&
        !(draft.source === "notion" && !notionAllowed)
            ? draft
            : null;

    return (
        <div className="contents" {...drop.props}>
            <ImportPage>
                <ImportBar />
                <ImportTabs count={records.length} onTab={onTab} tab={tab} />
                {resumable ? <ResumeNotice draft={resumable} /> : null}
                <div className="mt-4">
                    <DropTarget onChoose={(file) => openFile(file, null)} over={pageOver} />
                </div>
                <div className="mt-5 grid min-w-0 items-start gap-x-8 gap-y-7 @5xl:grid-cols-[456px_minmax(0,1fr)]">
                    <div className="@5xl:border-app-rule min-w-0 @5xl:border-e @5xl:pe-8">
                        <SourceGroup title={home.statements}>
                            {files.map((row) => (
                                <SourceRow
                                    hint={row.hint}
                                    key={row.source}
                                    last={lastOf(row.source)}
                                    onClick={() => choose(row.source)}
                                    source={row.source}
                                    title={row.title}
                                />
                            ))}
                        </SourceGroup>
                        <div className="mt-7">
                            <SourceGroup
                                action={
                                    <Button
                                        className="text-muted-foreground hover:text-app-ink -me-2 h-7 px-2 max-sm:min-h-11"
                                        onClick={() => setSuggesting(true)}
                                        size="sm"
                                        type="button"
                                        variant="ghost"
                                    >
                                        {sources.notListed}
                                    </Button>
                                }
                                title={sources.fromApp}
                            >
                                {apps.map((row) => (
                                    <SourceRow
                                        hint={row.hint}
                                        key={row.source}
                                        last={lastOf(row.source)}
                                        onClick={() => choose(row.source)}
                                        over={overMoneyPro && row.source === "moneyPro"}
                                        source={row.source}
                                        title={row.title}
                                    />
                                ))}
                            </SourceGroup>
                        </div>
                    </div>
                    <div className="flex min-w-0 flex-col">
                        <section className="flex min-w-0 flex-col">
                            <div className="flex h-9 items-center justify-between gap-2">
                                <h2 className="text-app-title leading-6 font-semibold">{home.recent}</h2>
                                {records.length > 0 ? (
                                    <Button
                                        className="text-muted-foreground hover:text-app-ink -me-2 h-7 px-2 max-sm:min-h-11"
                                        onClick={() => onTab("history")}
                                        size="sm"
                                        type="button"
                                        variant="ghost"
                                    >
                                        {home.seeAll}
                                    </Button>
                                ) : null}
                            </div>
                            {records.length > 0 ? (
                                <ul
                                    className="divide-app-rule border-app-rule group/rows divide-y border-b"
                                    {...rowsEnter}
                                >
                                    {records.slice(0, RECENT).map((record, index) => (
                                        <li
                                            className={cn(ROW_WRAP, IMPORT_ROW)}
                                            key={record.id}
                                            style={importRowStyle(index)}
                                        >
                                            <RecordLine record={record} />
                                        </li>
                                    ))}
                                </ul>
                            ) : (
                                <div className="flex min-h-[300px] flex-1 flex-col items-center justify-center gap-1.5 px-4 py-10 text-center">
                                    <b className="text-app-body text-app-ink font-medium">{history.noImports}</b>
                                </div>
                            )}
                        </section>
                        <section className="mt-8 max-sm:hidden">
                            <h2 className="text-app-title h-9 leading-6 font-semibold">{home.privacy}</h2>
                            <dl className="text-app-label border-app-rule border-b">
                                <div className="border-app-rule flex min-h-11 items-center justify-between gap-3 border-t">
                                    <dt className="text-muted-foreground">{home.csvAndAppFiles}</dt>
                                    <dd className="text-app-ink text-end">{sources.readOnDevice}</dd>
                                </div>
                                <div className="border-app-rule flex min-h-11 items-center justify-between gap-3 border-t">
                                    <dt className="text-muted-foreground">{home.bankStatements}</dt>
                                    <dd className="text-app-ink text-end">{home.textToAi}</dd>
                                </div>
                            </dl>
                        </section>
                    </div>
                </div>
            </ImportPage>
            {notionAllowed ? <NotionDialog onClose={() => setNotionOpen(false)} open={notionOpen} /> : null}
            <SuggestDialog onClose={() => setSuggesting(false)} open={suggesting} />
        </div>
    );
}
