import Add01Icon from "@hugeicons/core-free-icons/Add01Icon";
import ArrowRight01Icon from "@hugeicons/core-free-icons/ArrowRight01Icon";
import { useNavigate } from "@tanstack/react-router";
import { Button } from "panelui-web/button";
import { Tabs } from "panelui-web/tabs";
import { useState } from "react";
import type { CSSProperties, ReactNode } from "react";
import { useIntlayer } from "react-intlayer";

import { Glyph } from "@/components/dashboard/accounts/glyph";
import { Empty } from "@/components/dashboard/home/empty";
import { SuggestDialog } from "@/components/dashboard/settings/about/suggest";
import { viewTransition } from "@/lib/motion";

import { handOff, kindOf, routeOf } from "./hand-off";
import { HistoryView, ImportTable, useRecordDay } from "./history";
import { NotionDialog, useExportUpload, useNotion, useNotionAllowed } from "./notion";
import { Card, ImportBar, ImportPage, SourceTile, useFileDrop } from "./parts";
import { useImportHistory } from "./store";
import type { ImportRecord, ImportSource } from "./store";
import { importToasts } from "./toasts";
import { useImportReconcile, useImportStore } from "./undo";

type Tab = "history" | "new";

const RECENT = 4;
const READABLE = /\.(?:csv|tsv|txt|pdf|mmbackup|xlsx|fydb)$/i;
const ZIP = /\.zip$/i;

const APP_ROUTE = {
    bluecoins: "/import/bluecoins",
    moneyManager: "/import/money-manager",
    moneyPro: "/import/money-pro",
    tuCaja: "/import/tu-caja",
} as const;

function useOpenFile() {
    const navigate = useNavigate();
    const { home } = useIntlayer("dashboard-import");
    const notionAllowed = useNotionAllowed();
    const upload = useExportUpload((message) => importToasts.add({ title: message, type: "destructive" }));
    return (file: File, source: ImportSource | null = null) => {
        if (ZIP.test(file.name)) {
            if (notionAllowed) {
                void upload(file);
            } else {
                importToasts.add({ title: home.unknownFile.value, type: "destructive" });
            }
            return;
        }
        if (!READABLE.test(file.name) && file.type !== "text/csv" && file.type !== "application/pdf") {
            importToasts.add({ title: home.unknownFile.value, type: "destructive" });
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

export function ImportTabs({
    count,
    onTab,
    tab,
    variant = "underline",
}: {
    count: number;
    onTab: (tab: Tab) => void;
    tab: Tab;
    variant?: "segmented" | "underline";
}) {
    const { tabs } = useIntlayer("dashboard-import");
    return (
        <Tabs
            className="min-w-0"
            onValueChange={(value) => onTab(value === "history" ? "history" : "new")}
            value={tab}
            variant={variant}
        >
            <Tabs.List aria-label={tabs.newImport.value}>
                <Tabs.Trigger value="new">{tabs.newImport}</Tabs.Trigger>
                <Tabs.Trigger value="history">
                    {tabs.history}
                    <Tabs.Badge className="dash-figure text-muted-foreground bg-transparent! px-0">{count}</Tabs.Badge>
                </Tabs.Trigger>
            </Tabs.List>
        </Tabs>
    );
}

interface Row {
    hint: ReactNode;
    source: ImportSource;
    title: ReactNode;
}

function SourceRow({
    at,
    hint,
    last,
    onClick,
    source,
    title,
}: {
    at: number;
    hint: ReactNode;
    last: ReactNode;
    onClick: () => void;
    source: ImportSource;
    title: ReactNode;
}) {
    return (
        <li
            data-source={source}
            className="app-row-in border-t first:border-t-0"
            // SAFETY: CSS custom properties are legal inline styles.
            style={{ "--i": at } as CSSProperties}
        >
            <button
                className="hover:bg-app-fill/40 focus-visible:ring-ring flex w-full min-w-0 items-center gap-3 px-4 py-3 text-start transition-colors focus-visible:ring-2 focus-visible:outline-none focus-visible:ring-inset"
                onClick={onClick}
                type="button"
            >
                <SourceTile size="sm" source={source} />
                <span className="min-w-0 flex-1">
                    <b className="text-app-body block leading-5 font-medium wrap-break-word">{title}</b>
                    <small className="text-muted-foreground text-app-label block leading-5 wrap-break-word">
                        {hint}
                    </small>
                </span>
                {last ? (
                    <span className="dash-figure text-app-caption text-muted-foreground hidden flex-none sm:block">
                        {last}
                    </span>
                ) : null}
                <Glyph className="text-muted-foreground flex-none" icon={ArrowRight01Icon} size={15} />
            </button>
        </li>
    );
}

function SourceGroup({ children, title }: { children: ReactNode; title: ReactNode }) {
    return (
        <section className="flex min-w-0 flex-col gap-2">
            <h2 className="text-app-title leading-6 font-semibold">{title}</h2>
            <ul className="bg-card rounded-app-xl min-w-0 overflow-clip border">{children}</ul>
        </section>
    );
}

function NewImportButton({ onClick }: { onClick: () => void }) {
    const { history } = useIntlayer("dashboard-import");
    return (
        <Button className="gap-1.5" onClick={onClick}>
            <Glyph icon={Add01Icon} size={16} />
            {history.newImport}
        </Button>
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
    const notionAllowed = useNotionAllowed();
    const notion = useNotion();
    const [notionOpen, setNotionOpen] = useState(notionReturn && notionAllowed);
    const [suggesting, setSuggesting] = useState(false);
    const openFile = useOpenFile();
    // Money Pro reports can have the same extension as a bank statement.
    const drop = useFileDrop((file, target) =>
        openFile(file, target instanceof Element && target.closest('[data-source="moneyPro"]') ? "moneyPro" : null)
    );
    const day = useRecordDay();

    const last = new Map<ImportSource, ImportRecord>();
    for (const record of records) {
        if (record.undoneAt === null && !last.has(record.source)) {
            last.set(record.source, record);
        }
    }
    const lastOf = (source: ImportSource) => {
        const record = last.get(source);
        return record ? day.short(record.at) : null;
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

    const files: Row[] = [
        { hint: sources.csvHint, source: "csv", title: sources.csv },
        { hint: drop.over ? sources.readByAiFile : sources.pdfHint, source: "pdf", title: sources.pdf },
        ...(notionAllowed ? [{ hint: notionHint, source: "notion" as const, title: sources.notion }] : []),
    ];
    const apps: Row[] = [
        { hint: sources.moneyManagerHint, source: "moneyManager", title: sources.moneyManager },
        { hint: sources.tuCajaHint, source: "tuCaja", title: sources.tuCaja },
        { hint: sources.bluecoinsHint, source: "bluecoins", title: sources.bluecoins },
        { hint: drop.over ? home.dropHere : sources.moneyProHint, source: "moneyPro", title: sources.moneyPro },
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
                <ImportBar tabs={<ImportTabs count={records.length} onTab={onTab} tab={tab} />} title={history.imports}>
                    <NewImportButton onClick={() => onTab("new")} />
                </ImportBar>
                {records.length > 0 && store ? (
                    <HistoryView records={records} store={store} />
                ) : (
                    <Card className="mt-4 flex-1">
                        <EmptyHistory onNew={() => onTab("new")} />
                    </Card>
                )}
            </ImportPage>
        );
    }

    return (
        <div className="contents" {...drop.props}>
            <ImportPage>
                <ImportBar />
                <ImportTabs count={records.length} onTab={onTab} tab={tab} />
                <div
                    className={`mt-5 grid min-w-0 items-start gap-x-6 gap-y-7 md:grid-cols-2 ${drop.over ? "ring-primary rounded-app-xl ring-2 ring-offset-4" : ""}`}
                >
                    <SourceGroup title={home.statements}>
                        {files.map((row, index) => (
                            <SourceRow
                                at={index}
                                hint={row.hint}
                                key={row.source}
                                last={lastOf(row.source)}
                                onClick={() => choose(row.source)}
                                source={row.source}
                                title={row.title}
                            />
                        ))}
                    </SourceGroup>
                    <SourceGroup title={sources.fromApp}>
                        {apps.map((row, index) => (
                            <SourceRow
                                at={index + files.length}
                                hint={row.hint}
                                key={row.source}
                                last={lastOf(row.source)}
                                onClick={() => choose(row.source)}
                                source={row.source}
                                title={row.title}
                            />
                        ))}
                    </SourceGroup>
                </div>
                <div className="mt-3">
                    <Button
                        className="text-muted-foreground text-app-label hover:text-foreground h-auto gap-2 p-0 text-start font-normal"
                        onClick={() => setSuggesting(true)}
                        variant="ghost"
                    >
                        <Glyph icon={Add01Icon} size={15} />
                        {sources.notListed}
                    </Button>
                </div>
                {records.length > 0 && store ? (
                    <Card
                        action={
                            <Button onClick={() => onTab("history")} size="sm" variant="ghost">
                                {home.seeAll}
                            </Button>
                        }
                        className="mt-6"
                        title={home.recent}
                    >
                        <ImportTable records={records.slice(0, RECENT)} store={store} />
                    </Card>
                ) : null}
            </ImportPage>
            {notionAllowed ? <NotionDialog onClose={() => setNotionOpen(false)} open={notionOpen} /> : null}
            <SuggestDialog onClose={() => setSuggesting(false)} open={suggesting} />
        </div>
    );
}

function EmptyHistory({ onNew }: { onNew: () => void }) {
    const { history } = useIntlayer("dashboard-import");
    return (
        <Empty
            action={
                <Button className="gap-1.5" onClick={onNew}>
                    <Glyph icon={Add01Icon} size={16} />
                    {history.newImport}
                </Button>
            }
            body={history.noImportsHint}
            kind="dock"
            title={history.noImports}
        />
    );
}

export type { Tab };
