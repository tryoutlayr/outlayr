import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { useRef, useState, useSyncExternalStore } from "react";
import type { ReactNode } from "react";

import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { useLedgerCommitter } from "@/components/dashboard/shell/ledger-committer";
import { allowAi, hasAiConsent, useAiConsent } from "@/lib/ai-consent";
import { scrubLabel } from "@/lib/import-file";
import { useLanded } from "@/lib/ledger-db";
import { metaFlag, useMeta } from "@/lib/ledger-settings";
import { viewTransition } from "@/lib/motion";
import { transferAccounts } from "@/lib/transfer-create";

import { askSuggestions, MAX_ASKED } from "./ai";
import type { AiAnswer } from "./ai";
import type { BalanceProjection } from "./done-totals";
import { useDraft } from "./draft";
import type { Draft, DraftSource, DraftStore } from "./draft";
import { DoneStep, ImportingStep, useRunImport } from "./file-done";
import type { Finished } from "./file-done";
import { isPdf, readImportFile } from "./file-flow";
import type { Upload } from "./file-flow";
import { MatchStep } from "./file-match";
import { draftName } from "./file-parts";
import { ResolveStep } from "./file-resolve";
import type { AiStatus } from "./file-resolve";
import { importable, ReviewStep, useAccountCurrency, useReviewProjection } from "./file-review";
import { FileStepDirectionContext } from "./file-shell";
import { UploadStep } from "./file-upload";
import { peekHandOff, takeHandOff } from "./hand-off";
import type { HandOff } from "./hand-off";
import { useFileModel } from "./model";
import type { FileModel } from "./model";
import { useNotionAllowed } from "./notion";
import { ImportOriginContext } from "./parts";
import { recoveredImport, syncedIds } from "./repair";
import { useDraftStore, useImportStore } from "./undo";
import { WizardFocus } from "./wizard-focus";

type Kind = "csv" | "pdf";

type Run =
    | { count: number; kind: "failed"; reason: "commit" | "storage" }
    | { kind: "idle" }
    | { count: number; kind: "importing"; model: FileModel; projection: BalanceProjection | null };

const NO_ASKED = [] as const;

/** Labels nothing on the device could place, the only text that leaves it. */
const NO_LABELS: readonly string[] = [];
const unplacedMemo = new WeakMap<FileModel, readonly string[]>();

/** Kept per model: the compiled hook reads it before a query hook, so it gets no cache slot of its own. */
function unplaced(model: FileModel) {
    const kept = unplacedMemo.get(model);
    if (kept) {
        return kept;
    }
    const labels = scanUnplaced(model);
    unplacedMemo.set(model, labels);
    return labels;
}

function scanUnplaced(model: FileModel) {
    const labels = model.groups.flatMap((group) =>
        group.fromCategory || group.found !== "none" ? [] : [scrubLabel(group.label)]
    );
    return [...new Set(labels.filter((label) => label !== ""))].slice(0, MAX_ASKED);
}

function aiStatus({
    consent,
    draft,
    labels,
    query,
}: {
    consent: boolean;
    draft: Draft;
    labels: number;
    query: { data: { answer: AiAnswer; sent: number } | undefined; isError: boolean };
}): AiStatus {
    if (draft.suggestions !== null) {
        return { kind: "answered", sent: query.data?.sent ?? draft.suggestions.length };
    }
    if (labels === 0) {
        return { kind: "answered", sent: 0 };
    }
    if (!consent) {
        return { kind: "failed", reason: "aiOff" };
    }
    if (query.data && !query.data.answer.ok) {
        return { kind: "failed", reason: query.data.answer.reason };
    }
    return query.isError ? { kind: "failed", reason: "providerError" } : { kind: "asking" };
}

function useSuggestions(draft: Draft, model: FileModel, store: DraftStore) {
    const { ledger } = useDashboard();
    const consent = useAiConsent();
    // Smart fill off means nothing is sent to classify, the same promise the app keeps.
    const labels = metaFlag(useMeta(), "aiEnrichment", true) ? unplaced(model) : NO_LABELS;
    const wanted = draft.step === "resolve" && draft.suggestions === null && consent && labels.length > 0;
    const query = useQuery({
        enabled: wanted,
        queryFn: async () => {
            const answer = await askSuggestions(labels, ledger.books);
            // The draft may have been cancelled or replaced while the model thought about it.
            if (answer.ok && store.snapshot().draft?.id === draft.id) {
                store.change({ suggestions: answer.suggestions });
            }
            return { answer, sent: labels.length };
        },
        queryKey: ["import-suggestions", draft.id],
        retry: false,
        staleTime: Number.POSITIVE_INFINITY,
    });
    const retry = () => {
        void query.refetch();
    };
    return { retry, status: aiStatus({ consent, draft, labels: labels.length, query }) };
}

function Wizard({
    blocked,
    draft,
    failed,
    failedCount,
    lost,
    onCancel,
    onDifferentFile,
    onFinished,
    restored,
    run,
    setRun,
    startOverDisabled,
    store,
}: {
    blocked: boolean;
    draft: Draft;
    failed: boolean;
    failedCount: number;
    lost: boolean;
    onCancel: () => void;
    onDifferentFile: () => void;
    onFinished: (finished: Finished) => void;
    restored: boolean;
    run: Run;
    setRun: (run: Run) => void;
    startOverDisabled: boolean;
    store: DraftStore;
}) {
    const model = useFileModel(draft, NO_ASKED);
    const ai = useSuggestions(draft, model, store);
    const runImport = useRunImport();
    const notionAllowed = useNotionAllowed();
    const { projection } = useReviewProjection(draft, model);

    if (draft.step === "match") {
        return <MatchStep draft={draft} onCancel={onCancel} onDifferentFile={onDifferentFile} store={store} />;
    }
    if (draft.step === "resolve") {
        return (
            <ResolveStep
                ai={ai.status}
                draft={draft}
                model={model}
                onBack={() => {
                    if (draft.source === "pdf") {
                        onDifferentFile();
                        return;
                    }
                    store.change({ step: "match" });
                }}
                onCancel={onCancel}
                onRetryAi={ai.retry}
                onTurnOnAi={allowAi}
                store={store}
            />
        );
    }
    if (run.kind === "importing") {
        return <ImportingStep count={run.count} draft={draft} model={run.model} projection={run.projection} />;
    }
    const finish = (finished: Finished) => {
        store.clear();
        onFinished(finished);
    };
    const start = (imported: BalanceProjection | null) => {
        if (draft.source === "notion" && !notionAllowed) {
            onCancel();
            return;
        }
        // Its plan never reached storage, so a fresh write here could double a batch that already landed.
        if (lost) {
            return;
        }
        store.settle();
        // A failed write, this tab or a reload, replays the plan it froze rather than reading the file again.
        const held = failed ? store.pending(draft.id) : null;
        if (held) {
            const count = held.plan.entries.length;
            setRun({ count, kind: "importing", model, projection: imported });
            runImport(
                draft,
                model,
                {
                    capped: () => setRun({ kind: "idle" }),
                    failed: (reason) => setRun({ count, kind: "failed", reason }),
                    saved: finish,
                },
                held
            );
            return;
        }
        const count = importable(model).length;
        setRun({ count, kind: "importing", model, projection: imported });
        runImport(draft, model, {
            // The Plan page opens over a wizard that never started, so it must read as review again.
            capped: () => setRun({ kind: "idle" }),
            failed: (reason) => setRun({ count, kind: "failed", reason }),
            saved: finish,
        });
    };
    return (
        <ReviewStep
            blocked={blocked}
            draft={draft}
            failed={failed}
            lost={lost}
            model={model}
            onBack={() => store.change({ step: "resolve" })}
            onImport={start}
            onStartOver={onDifferentFile}
            projection={projection}
            restored={restored}
            retryCount={failed ? failedCount : null}
            startOverDisabled={startOverDisabled}
            store={store}
        />
    );
}

// A handoff must not replace the frozen plan before its landed rows have been reconciled.
function interrupted(store: DraftStore) {
    const { draft } = store.snapshot();
    return draft && (store.pending(draft.id) !== null || store.pendingLost(draft.id));
}

const draftSource = (handed: HandOff["source"]): DraftSource => (handed === "notion" ? "notion" : "csv");

export function FileImport({ fromData = false, kind }: { fromData?: boolean; kind: Kind }) {
    const navigate = useNavigate();
    const { ledger } = useDashboard();
    const committer = useLedgerCommitter();
    const landed = useLanded();
    const sending = useSyncExternalStore(
        committer.subscribe,
        () => committer.pending().sending,
        () => 0
    );
    const store = useDraftStore();
    const records = useImportStore();
    const currencyOf = useAccountCurrency();
    const { draft, restored } = useDraft(store);
    const [upload, setUpload] = useState<Upload>({ kind: "idle" });
    const [finished, setFinished] = useState<Finished | null>(null);
    // Kept above the keyed step: a failed batch keeps its rows and ids while review is left and reopened.
    const [run, setRun] = useState<Run>({ kind: "idle" });
    const [into, setInto] = useState<string | null>();
    const [handed] = useState(peekHandOff);
    const reading = useRef(0);
    const pending = draft && store ? store.pending(draft.id) : null;
    const lost = draft && store ? store.pendingLost(draft.id) : false;
    const failed = run.kind === "failed" || (run.kind === "idle" && (pending !== null || lost));
    const blocked = run.kind === "failed" && run.reason === "storage";
    const failedCount = run.kind === "failed" ? run.count : (pending?.plan.entries.length ?? 0);
    // Start over rebuilds the record from the synced ledger, so it waits for landing and any resumed send.
    const startOverBlocked = pending !== null && (!landed || sending > 0);

    const toKind = (next: Kind) =>
        navigate({
            replace: true,
            search: { from: fromData ? "data" : undefined, kind: next },
            to: "/import/file",
        });

    const read = async (file: File, source: DraftSource) => {
        if (!store || interrupted(store)) {
            return;
        }
        const pdf = isPdf(file);
        if (pdf && kind !== "pdf") {
            void toKind("pdf");
        }
        if (pdf && !hasAiConsent()) {
            setUpload({ file, kind: "problem", problem: "aiOff" });
            return;
        }
        reading.current += 1;
        const turn = reading.current;
        setUpload({ file, kind: "reading", phase: pdf ? "uploading" : "reading" });
        const outcome = await readImportFile(file, {
            ledger,
            onPhase: (phase) => turn === reading.current && setUpload({ file, kind: "reading", phase }),
            source,
            today: ledger.today,
        });
        if (turn !== reading.current || interrupted(store)) {
            return;
        }
        if (!outcome.ok) {
            setUpload({ file, kind: "problem", problem: outcome.problem });
            return;
        }
        setUpload({ kind: "idle" });
        setFinished(null);
        setRun({ kind: "idle" });
        // The destination chosen before reading wins, even when that choice was no account.
        const chosen =
            into !== undefined && !outcome.draft.targets.includes("account")
                ? { ...outcome.draft, intoAccountId: into }
                : outcome.draft;
        store.start(chosen);
    };

    // A file dropped on the home page starts reading here once; a query runs it outside render without an effect.
    useQuery({
        enabled: handed !== null && store !== null,
        gcTime: 0,
        queryFn: async () => {
            const taken = takeHandOff();
            if (taken) {
                await read(taken.file, draftSource(taken.source));
            }
            return true;
        },
        queryKey: ["import-hand-off", handed?.file.name, handed?.file.lastModified, handed?.file.size],
        retry: false,
        staleTime: Number.POSITIVE_INFINITY,
    });

    const order: readonly string[] = ["upload", "match", "resolve", "review", "done"];
    const step = finished ? "done" : (draft?.step ?? "upload");
    const [shownStep, setShownStep] = useState(step);
    const [direction, setDirection] = useState<"next" | "prev">("next");
    if (shownStep !== step) {
        setDirection(order.indexOf(step) > order.indexOf(shownStep) ? "next" : "prev");
        setShownStep(step);
    }
    const focusStep = run.kind === "importing" ? "importing" : step;
    const wrap = (view: ReactNode) => (
        <ImportOriginContext value={fromData}>
            <FileStepDirectionContext value={direction}>
                <WizardFocus back={direction === "prev"} step={failed ? "failed" : focusStep}>
                    <div className="flex min-h-full min-w-0 flex-1 flex-col" key={step}>
                        {view}
                    </div>
                </WizardFocus>
            </FileStepDirectionContext>
        </ImportOriginContext>
    );

    const reset = () => {
        reading.current += 1;
        setUpload({ kind: "idle" });
        setRun({ kind: "idle" });
    };
    const cancel = () => {
        reset();
        store?.clear();
        if (fromData) {
            return navigate({ to: "/settings/data" });
        }
        return navigate({ to: "/import", viewTransition: viewTransition("push-left", { back: true }) });
    };
    // A reload left a plan whose commit failed; rows that landed need a record before the draft is cleared.
    const startOver = () => {
        const held = draft && store ? store.pending(draft.id) : null;
        if (held && draft) {
            // The record is rebuilt from the synced ledger, and a send still in flight would land after it.
            if (!records || !landed || sending > 0) {
                return;
            }
            const recovered = recoveredImport(
                held.plan,
                {
                    at: held.at,
                    currency: currencyOf(draft.targets.includes("account") ? null : draft.intoAccountId),
                    duplicates: held.duplicates,
                    id: draft.id,
                    name: draftName(draft),
                    source: draft.source,
                    statement: null,
                },
                syncedIds(ledger.books)
            );
            // The stored plan is the only replay for rows that landed, so it stays until its record is saved.
            if (recovered && !records.add(recovered)) {
                setRun({ count: held.plan.entries.length, kind: "failed", reason: "storage" });
                return;
            }
        }
        reset();
        store?.clear();
    };

    if (finished) {
        return wrap(
            <DoneStep
                finished={finished}
                onAnother={() => {
                    setFinished(null);
                    reset();
                }}
            />
        );
    }
    if (draft && store) {
        return wrap(
            <Wizard
                blocked={blocked}
                draft={draft}
                failed={failed}
                failedCount={failedCount}
                lost={lost}
                onCancel={cancel}
                onDifferentFile={startOver}
                onFinished={setFinished}
                restored={restored}
                run={run}
                setRun={setRun}
                startOverDisabled={startOverBlocked}
                store={store}
            />
        );
    }
    return wrap(
        <UploadStep
            intoAccountId={into === undefined ? (transferAccounts(ledger.books)[0]?.localId ?? null) : into}
            kind={kind}
            onCancel={cancel}
            onCsvInstead={() => {
                reset();
                void toKind("csv");
            }}
            onFile={(file) => {
                void read(file, "csv");
            }}
            onIntoAccount={setInto}
            onKind={(next) => {
                reset();
                void toKind(next);
            }}
            onRemove={reset}
            onTurnOnAi={(file) => {
                allowAi();
                void read(file, "csv");
            }}
            upload={upload}
        />
    );
}
