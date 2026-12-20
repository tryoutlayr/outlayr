import { convexQuery } from "@convex-dev/react-query";
import LinkSquare02Icon from "@hugeicons/core-free-icons/LinkSquare02Icon";
import Unlink01Icon from "@hugeicons/core-free-icons/Unlink01Icon";
import Upload04Icon from "@hugeicons/core-free-icons/Upload04Icon";
import type { IconSvgElement } from "@hugeicons/react";
import { api } from "@outlayr/backend/convex/_generated/api";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useMatch, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import type { ReactNode } from "react";
import { useIntlayer, useLocale } from "react-intlayer";

import { Glyph } from "@/components/dashboard/accounts/glyph";
import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { RadioGroup } from "@/components/ui/radio";
import { authClient } from "@/lib/auth-client";
import { convexClient } from "@/lib/convex";
import { errorCode } from "@/lib/error-ref";
import { csvFromArchive, csvFromNotionTables, isZip } from "@/lib/import-archive";
import { viewTransition } from "@/lib/motion";
import { cn } from "@/lib/utils";

import { usePhoneDialog, ImportDialog } from "./dialogs";
import { handOff } from "./hand-off";
import { FilePicker, Notice, SourceTile } from "./parts";

const SOURCES_KEY = ["notion", "sources"] as const;
const SOURCES_FRESH_MS = 60_000;
const NOTION_RETURN = "/import?kind=notion";

type NotionTrouble = "rateLimited" | "revoked" | "unavailable";

interface NotionFailure {
    action: "disconnect" | "import" | "upload";
    message: string;
}

export function useNotionAllowed() {
    const profileId = useMatch({
        from: "/_account/_app",
        select: (match) => match.loaderData?.profileId ?? null,
        shouldThrow: false,
    });
    return profileId === null;
}

function troubleOf(error: Error): NotionTrouble {
    const code = errorCode(error);
    if (code === "NOTION_RATE_LIMITED") {
        return "rateLimited";
    }
    return code === "NOTION_REVOKED" || code === "NOTION_NOT_CONNECTED" ? "revoked" : "unavailable";
}

export function useNotion() {
    const allowed = useNotionAllowed();
    const { data: connected } = useQuery(convexQuery(api.notion.connected, {}));
    const sources = useQuery({
        enabled: allowed && connected === true,
        queryFn: () => convexClient().action(api.notion.sources, {}),
        queryKey: SOURCES_KEY,
        retry: false,
        staleTime: SOURCES_FRESH_MS,
    });
    return { connected: connected === true, sources };
}

const connect = () => authClient.linkSocial({ callbackURL: NOTION_RETURN, provider: "notion" });

/** A `try` in a component makes the compiler bail, so a job's failure comes back as a value instead. */
async function attempt<Value>(
    job: () => Promise<Value>
): Promise<{ ok: true; value: Value } | { error: unknown; ok: false }> {
    try {
        return { ok: true, value: await job() };
    } catch (error) {
        return { error, ok: false };
    }
}

const csvOfZip = (bytes: Uint8Array) => {
    try {
        return isZip(bytes) ? csvFromArchive(bytes) : null;
    } catch {
        return null;
    }
};

/** Hands the ledger CSV to the file flow, named the way history will show it. */
function useStartFile() {
    const navigate = useNavigate();
    return (csv: string, name: string) => {
        handOff(new File([csv], `${name}.csv`, { type: "text/csv" }), "notion");
        void navigate({ search: { kind: "csv" }, to: "/import/file", viewTransition: viewTransition("push-left") });
    };
}

export function useExportUpload(onError: (message: string) => void) {
    const { notion } = useIntlayer("dashboard-import");
    const start = useStartFile();
    const allowed = useNotionAllowed();
    return async (file: File) => {
        if (!allowed) {
            onError(notion.error.zip.value);
            return;
        }
        const bytes = new Uint8Array(await file.arrayBuffer());
        const csv = csvOfZip(bytes);
        if (csv === null) {
            onError(notion.error.zip.value);
            return;
        }
        start(csv, file.name.replace(/\.zip$/i, ""));
    };
}

function ConnectDialog({ onClose, open }: { onClose: () => void; open: boolean }) {
    const { cancel, notion } = useIntlayer("dashboard-import");
    const [way, setWay] = useState<"connect" | "upload">("connect");
    const [failed, setFailed] = useState<string | null>(null);
    const upload = useExportUpload(setFailed);
    return (
        <ImportDialog
            footer={
                <>
                    <Button onClick={onClose} type="button" variant="ghost">
                        {cancel}
                    </Button>
                    <FilePicker accept=".zip,application/zip" onFile={(file) => upload(file)}>
                        {(pick) => (
                            <Button
                                onClick={async () => {
                                    setFailed(null);
                                    if (way === "upload") {
                                        pick();
                                        return;
                                    }
                                    const { error } = await connect();
                                    if (error) {
                                        setFailed(notion.connectFailed.value);
                                    }
                                }}
                                type="button"
                                variant="default"
                            >
                                {way === "upload" ? notion.continueUpload : notion.connectNotion}
                            </Button>
                        )}
                    </FilePicker>
                </>
            }
            onClose={onClose}
            open={open}
            title={notion.title}
        >
            <div className="flex items-start gap-3 max-sm:hidden">
                <SourceTile size="sm" source="notion" />
                <p className="text-app-body text-app-ink min-w-0 leading-5">{notion.text}</p>
            </div>
            <RadioGroup
                aria-label={notion.title.value}
                className="gap-1.5"
                onValueChange={(next) => setWay(next === "upload" ? "upload" : "connect")}
                value={way}
            >
                <RadioGroup.Card className="border-transparent bg-transparent dark:bg-transparent" value="connect">
                    <RadioGroup.CardBody>
                        <RadioGroup.CardTitle>{notion.connectNotion}</RadioGroup.CardTitle>
                        <RadioGroup.CardDescription>{notion.connectHint}</RadioGroup.CardDescription>
                    </RadioGroup.CardBody>
                </RadioGroup.Card>
                <RadioGroup.Card className="border-transparent bg-transparent dark:bg-transparent" value="upload">
                    <RadioGroup.CardBody>
                        <RadioGroup.CardTitle>{notion.uploadChoice}</RadioGroup.CardTitle>
                        <RadioGroup.CardDescription>{notion.uploadExportHint}</RadioGroup.CardDescription>
                    </RadioGroup.CardBody>
                </RadioGroup.Card>
            </RadioGroup>
            {failed ? <Notice className="px-0" title={failed} /> : null}
        </ImportDialog>
    );
}

function MoreRow({
    children,
    icon,
    onClick,
    tone = "",
}: {
    children: ReactNode;
    icon?: IconSvgElement;
    onClick: () => void;
    tone?: string;
}) {
    return (
        <button
            className={cn(
                "hover:bg-app-hover focus-visible:ring-app-tint/60 text-app-label flex min-h-11 w-full min-w-0 items-center gap-3 px-1 text-start font-medium transition-colors outline-none focus-visible:ring-2 focus-visible:ring-inset",
                tone
            )}
            onClick={onClick}
            type="button"
        >
            <span className="min-w-0 flex-1 wrap-anywhere">{children}</span>
            {icon ? (
                <Glyph className={cn("flex-none max-sm:hidden", tone ? "" : "text-app-ink")} icon={icon} size={16} />
            ) : null}
        </button>
    );
}

function useKeptFailure(error: Error | null, pending: boolean) {
    const [kept, setKept] = useState<Error | null>(error);
    if (error !== null) {
        if (error !== kept) {
            setKept(error);
        }
    } else if (!pending && kept !== null) {
        setKept(null);
    }
    return error ?? kept;
}

interface NotionSource {
    columns: readonly string[];
    id: string;
    ledger: boolean;
    title: string;
}

function SourcesSection({
    blank,
    chosen,
    countLabel,
    errorText,
    flip,
    loading,
    loadingText,
    sources,
}: {
    blank: boolean;
    chosen: ReadonlySet<string>;
    countLabel?: string;
    errorText?: ReactNode;
    flip: (id: string) => void;
    loading: boolean;
    loadingText: ReactNode;
    sources: readonly NotionSource[];
}) {
    const { notion } = useIntlayer("dashboard-import");
    return (
        <div>
            <div className="border-app-rule flex h-10 items-center justify-between gap-3 border-b">
                <h3 className="text-app-body text-app-ink font-semibold">{notion.databases}</h3>
                {countLabel ? (
                    <span className="dash-figure text-app-label text-muted-foreground">{countLabel}</span>
                ) : null}
            </div>
            {loading ? (
                <div className="border-app-rule text-app-body text-app-ink border-b px-1 py-3">{loadingText}</div>
            ) : null}
            {errorText ? (
                <div className="border-app-rule text-app-body text-app-ink border-b px-1 py-3">{errorText}</div>
            ) : null}
            {blank ? (
                <div className="border-app-rule text-app-body text-app-ink border-b px-1 py-3">
                    {notion.noDatabases}
                </div>
            ) : null}
            {sources.length > 0 ? (
                <ul className="divide-app-rule border-app-rule divide-y border-b">
                    {sources.map((source) => (
                        <li key={source.id}>
                            <label
                                className={cn(
                                    "flex min-h-14 items-center gap-3 py-2.5",
                                    source.ledger ? "cursor-pointer" : "cursor-default"
                                )}
                                htmlFor={`notion-source-${source.id}`}
                            >
                                <span className={cn("min-w-0 flex-1", !source.ledger && "opacity-55")}>
                                    <b className="text-app-body block font-medium wrap-anywhere">{source.title}</b>
                                    <small className="text-muted-foreground text-app-label block wrap-anywhere">
                                        {source.ledger ? source.columns.join(", ") : notion.noDateAmount}
                                    </small>
                                </span>
                                <Checkbox
                                    checked={source.ledger && chosen.has(source.id)}
                                    className={cn("me-1 after:-inset-3.5", !source.ledger && "opacity-55")}
                                    disabled={!source.ledger}
                                    id={`notion-source-${source.id}`}
                                    onCheckedChange={() => flip(source.id)}
                                />
                            </label>
                        </li>
                    ))}
                </ul>
            ) : null}
        </div>
    );
}

function MoreSection({
    onConnect,
    onDisconnect,
    onUpload,
}: {
    onConnect: () => void;
    onDisconnect: () => void;
    onUpload: (file: File) => void;
}) {
    const { notion } = useIntlayer("dashboard-import");
    const phone = usePhoneDialog();
    return (
        <div>
            <div className={cn("border-app-rule flex h-10 items-center border-b", phone && "h-3 border-b-0")}>
                <h3 className={cn("text-app-body text-app-ink font-semibold", phone && "sr-only")}>{notion.more}</h3>
            </div>
            <div className="divide-app-rule border-app-rule divide-y border-b">
                <MoreRow icon={LinkSquare02Icon} onClick={onConnect}>
                    {notion.shareMore}
                </MoreRow>
                <FilePicker accept=".zip,application/zip" onFile={onUpload}>
                    {(pick) => (
                        <MoreRow icon={Upload04Icon} onClick={pick}>
                            {notion.uploadExport}
                        </MoreRow>
                    )}
                </FilePicker>
                <MoreRow icon={Unlink01Icon} onClick={onDisconnect} tone="text-app-danger-text">
                    {notion.disconnect}
                </MoreRow>
            </div>
        </div>
    );
}

function DatabasesDialog({
    notion: state,
    onClose,
    open,
}: {
    notion: ReturnType<typeof useNotion>;
    onClose: () => void;
    open: boolean;
}) {
    const { cancel, notion, retry } = useIntlayer("dashboard-import");
    const { locale } = useLocale();
    const { ledger } = useDashboard();
    const client = useQueryClient();
    const start = useStartFile();
    const [picked, setPicked] = useState<ReadonlySet<string> | null>(null);
    const [busy, setBusy] = useState(false);
    const [failed, setFailed] = useState<NotionFailure | null>(null);
    const upload = useExportUpload((message) => setFailed({ action: "upload", message }));
    const { data, error, isPending, refetch } = state.sources;
    const failure = useKeptFailure(error, isPending);
    const cached = data !== undefined;
    const sources = data?.sources ?? [];
    const ledgers = sources.filter((source) => source.ledger);
    const chosen = picked ?? new Set(ledgers.map((source) => source.id));
    const trouble = failure ? troubleOf(failure) : null;
    const waiting = trouble !== null && !cached;
    const stale = trouble !== null && cached;
    const blank = data !== undefined && sources.length === 0;
    const loading = isPending && !cached && failure === null;
    const withList = sources.length > 0;
    const time = new Intl.DateTimeFormat(locale === "en" ? "en-US" : locale, {
        day: "numeric",
        hour: "numeric",
        minute: "2-digit",
        month: "short",
        timeZone: "UTC",
    });
    const updated = (at: number) => time.format(new Date(at + ledger.offsetAt(at)));
    const flip = (id: string) =>
        setPicked(() => {
            const next = new Set(chosen);
            if (next.has(id)) {
                next.delete(id);
            } else {
                next.add(id);
            }
            return next;
        });

    const read = async () => {
        setBusy(true);
        setFailed(null);
        const outcome = await attempt(async () => {
            const tables = await convexClient().action(api.notion.tables, { ids: [...chosen] });
            const csv = csvFromNotionTables(tables);
            if (csv === null) {
                return "empty" as const;
            }
            start(csv, tables.map((table) => table.title).join(", "));
            return "started" as const;
        });
        if (!outcome.ok) {
            setFailed({ action: "import", message: notion.error.read.value });
            setBusy(false);
            return;
        }
        if (outcome.value === "empty") {
            setFailed({ action: "import", message: notion.error.noLedger.value });
        }
        setBusy(false);
    };

    const disconnect = async () => {
        setFailed(null);
        const outcome = await attempt(async () => {
            await convexClient().action(api.notion.disconnect, {});
            await client.invalidateQueries();
            onClose();
        });
        if (!outcome.ok) {
            setFailed({ action: "disconnect", message: notion.error.disconnect.value });
        }
    };

    const openRead = () => read();
    const openDisconnect = () => disconnect();

    let primaryLabel: ReactNode = notion.importSelected;
    if (chosen.size === 1) {
        primaryLabel = notion.importOne;
    } else if (chosen.size > 1) {
        primaryLabel = notion.importDatabases({ count: chosen.size });
    }
    let primaryDisabled = busy || chosen.size === 0;
    let primaryAction: () => void = openRead;
    if (busy) {
        primaryLabel = notion.reading;
        primaryDisabled = true;
    } else if (blank) {
        primaryLabel = notion.shareMorePages;
        primaryDisabled = false;
        primaryAction = connect;
    } else if (waiting && trouble !== null) {
        primaryLabel = trouble === "revoked" ? notion.connectAgain : retry;
        primaryDisabled = false;
        primaryAction = trouble === "revoked" ? connect : () => refetch();
    } else if (loading) {
        primaryLabel = notion.reading;
        primaryDisabled = true;
    } else if (failed?.action === "import") {
        primaryLabel = retry;
    }

    let errorText: ReactNode;
    if (waiting && trouble !== null) {
        errorText = notion.error[trouble];
    }
    const countLabel =
        withList && !loading && !waiting ? notion.countOf({ picked: chosen.size, total: sources.length }) : undefined;
    return (
        <ImportDialog
            footer={
                <>
                    <Button onClick={onClose} type="button" variant="ghost">
                        {cancel}
                    </Button>
                    <Button
                        aria-busy={busy || undefined}
                        disabled={primaryDisabled}
                        onClick={primaryAction}
                        type="button"
                        variant="default"
                    >
                        {primaryLabel}
                    </Button>
                </>
            }
            onClose={onClose}
            open={open}
            title={data?.workspaceName ?? notion.workspace}
        >
            <SourcesSection
                blank={blank}
                chosen={chosen}
                countLabel={countLabel}
                errorText={errorText}
                flip={flip}
                loading={loading}
                loadingText={notion.loading}
                sources={sources}
            />
            <MoreSection onConnect={connect} onDisconnect={openDisconnect} onUpload={upload} />
            {stale ? (
                <div className="border-app-rule text-app-body text-app-ink border-y px-1 py-3">
                    <b className="block font-medium">{notion.staleTitle}</b>
                    <small className="text-app-label text-muted-foreground mt-0.5 block">
                        {notion.staleDetail({ when: updated(state.sources.dataUpdatedAt) })}
                    </small>
                </div>
            ) : null}
            {failed ? <Notice className="px-0" title={failed.message} /> : null}
        </ImportDialog>
    );
}

export function NotionDialog({ onClose, open }: { onClose: () => void; open: boolean }) {
    const allowed = useNotionAllowed();
    const notion = useNotion();
    if (!allowed) {
        return null;
    }
    return notion.connected ? (
        <DatabasesDialog notion={notion} onClose={onClose} open={open} />
    ) : (
        <ConnectDialog onClose={onClose} open={open} />
    );
}
