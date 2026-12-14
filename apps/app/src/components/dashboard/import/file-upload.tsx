import Note01Icon from "@hugeicons/core-free-icons/Note01Icon";
import Pdf02Icon from "@hugeicons/core-free-icons/Pdf02Icon";
import { Button } from "panelui-web/button";
import { Frame } from "panelui-web/frame";
import type { ReactNode } from "react";
import { useIntlayer } from "react-intlayer";

import { Glyph } from "@/components/dashboard/accounts/glyph";
import { FormError } from "@/components/ui/form-error";

import type { Upload, UploadProblem } from "./file-flow";
import { DestinationCard } from "./file-parts";
import {
    Card,
    ContextStrip,
    DROPZONE,
    DropTile,
    FilePicker,
    fileSize,
    ImportBar,
    ImportPage,
    SOURCE_ICON,
    StepLine,
    useFileDrop,
} from "./parts";

type Kind = "csv" | "pdf";

const ACCEPT: Record<Kind, string> = {
    csv: ".csv,.tsv,.txt,text/csv,text/plain",
    pdf: ".pdf,application/pdf",
};

interface ProblemText {
    hint: ReactNode;
    title: ReactNode;
}

function useProblemText() {
    const { upload } = useIntlayer("dashboard-import");
    const { problem } = upload;
    return (kind: Kind, which: UploadProblem): ProblemText => {
        switch (which) {
            case "tooLarge":
            case "noRows":
            case "fewColumns": {
                return { hint: problem[`${which}Hint`], title: problem[`${which}Title`] };
            }
            case "notCsv": {
                return { hint: upload.notCsvHint, title: upload.notCsv };
            }
            case "notPdf": {
                return { hint: upload.notPdfHint, title: upload.notPdf };
            }
            case "notRead": {
                return { hint: upload.cantReadPdfHint, title: upload.cantReadPdf };
            }
            case "aiOff": {
                return { hint: upload.aiOffHint, title: upload.aiOff };
            }
            case "overLimit": {
                return { hint: problem.overLimitText, title: problem.overLimitTitle };
            }
            case "offline": {
                return { hint: problem.offlineHint, title: problem.offline };
            }
            case "cantOpen": {
                return { hint: problem.cantOpenHint, title: problem.cantOpen };
            }
            default: {
                return {
                    hint: kind === "pdf" ? problem.serviceText : problem.cantOpenHint,
                    title: problem.serviceTitle,
                };
            }
        }
    };
}

function Choose({ kind, open }: { kind: Kind; open: () => void }) {
    const { upload } = useIntlayer("dashboard-import");
    return (
        <Button className="gap-1.5" onClick={open}>
            <Glyph icon={kind === "pdf" ? Pdf02Icon : Note01Icon} size={16} />
            {kind === "pdf" ? upload.choosePdf : upload.chooseCsv}
        </Button>
    );
}

function CsvNeeds() {
    const { flow, upload } = useIntlayer("dashboard-import");
    const rows = [
        [upload.columns, upload.columnsNeed],
        [upload.rows, upload.rowsNeed],
        [flow.numbers, flow.numbersNeed],
    ] as const;
    return (
        <Card footer={upload.needsNote} title={upload.csvNeeds}>
            {rows.map(([label, value]) => (
                <div
                    className="text-app-label flex min-h-9 flex-wrap items-center gap-x-3 gap-y-1 border-b px-4 py-2 last:border-0"
                    key={label.value}
                >
                    <span className="text-muted-foreground">{label}</span>
                    <span className="text-end max-sm:ps-0 sm:ms-auto">{value}</span>
                </div>
            ))}
        </Card>
    );
}

const BAR = "bg-app-fill h-1 w-full overflow-hidden rounded-full";
const FILL = "bg-foreground h-full rounded-full transition-[width] duration-(--duration-app-dissolve)";

function FileLine({
    file,
    kind,
    onRemove,
    phaseLabel,
    problem,
    progress,
    reading,
}: {
    file: File;
    kind: Kind;
    onRemove: () => void;
    phaseLabel: ReactNode;
    problem: UploadProblem | null;
    progress: string;
    reading: boolean;
}) {
    const { flow } = useIntlayer("dashboard-import");
    const problemText = useProblemText();
    const bad = problem !== null && problem !== "aiOff";
    const detail = problem === null ? null : problemText(kind, problem);
    return (
        <div className="w-full">
            <div className="flex min-w-0 items-start gap-3">
                <span
                    className={`bg-app-fill rounded-app-sm flex size-10 flex-none items-center justify-center ${bad ? "text-app-warn" : "text-primary"}`}
                >
                    <Glyph icon={SOURCE_ICON[kind]} size={18} />
                </span>
                <div className="min-w-0 flex-1">
                    <b className="text-app-body block leading-5 font-medium wrap-break-word">{file.name}</b>
                    <small className="text-muted-foreground text-app-label block leading-5 wrap-break-word">
                        {reading ? `${flow.dropped.value} · ${fileSize(file.size)}` : fileSize(file.size)}
                    </small>
                </div>
                <Button onClick={onRemove} size="sm" variant="ghost">
                    {flow.remove}
                </Button>
            </div>
            {reading ? (
                <div className="mt-3 flex flex-wrap items-center gap-3">
                    <div aria-hidden className={BAR}>
                        <div className={FILL} style={{ width: `${progress === "1/2" ? 50 : 100}%` }} />
                    </div>
                    <span className="dash-figure text-app-label text-muted-foreground flex-none">
                        {progress} · {phaseLabel}
                    </span>
                </div>
            ) : null}
            {detail ? (
                <FormError className="mt-3" detail={detail.hint}>
                    {detail.title}
                </FormError>
            ) : null}
        </div>
    );
}

function DropBody({
    kind,
    onCsvInstead,
    onFile,
    over,
    problem,
}: {
    kind: Kind;
    onCsvInstead: () => void;
    onFile: (file: File) => void;
    over: boolean;
    problem: UploadProblem | null;
}) {
    const { upload } = useIntlayer("dashboard-import");
    const showCsv = problem === "notPdf" || problem === "tooLarge";
    let title: ReactNode = kind === "pdf" ? upload.dropPdf : upload.dropCsv;
    if (over) {
        title = upload.dropToRead;
    }
    return (
        <>
            <DropTile over={over} />
            <b className="text-app-title leading-5 font-semibold">{title}</b>
            <p className="text-muted-foreground text-app-label mt-1.5 leading-5">
                {kind === "pdf" ? upload.dropPdfHint : upload.dropCsvHint}
            </p>
            <div className="mt-4 flex flex-wrap justify-center gap-2">
                {showCsv ? (
                    <Button onClick={onCsvInstead} size="sm" variant="outline">
                        {upload.importCsvInstead}
                    </Button>
                ) : null}
                <FilePicker accept={ACCEPT[kind]} onFile={onFile}>
                    {(open) => <Choose kind={kind} open={open} />}
                </FilePicker>
            </div>
        </>
    );
}

export function UploadStep({
    intoAccountId,
    kind,
    onCancel,
    onCsvInstead,
    onFile,
    onIntoAccount,
    onKind,
    onRemove,
    onTurnOnAi,
    upload: state,
}: {
    intoAccountId: string | null;
    kind: Kind;
    onCancel: () => void;
    onCsvInstead: () => void;
    onFile: (file: File) => void;
    onIntoAccount: (value: string | null) => void;
    onKind: (kind: Kind) => void;
    onRemove: () => void;
    onTurnOnAi: (file: File) => void;
    upload: Upload;
}) {
    const copy = useIntlayer("dashboard-import");
    const { flow, home, sources, upload } = copy;
    const drop = useFileDrop(onFile);
    const file = state.kind === "idle" ? null : state.file;
    const source = kind === "pdf" ? "pdf" : "csv";
    const problem = state.kind === "problem" ? state.problem : null;
    const reading = state.kind === "reading";
    const uploading = kind === "pdf" && state.kind === "reading" && state.phase === "uploading";
    const progress = uploading ? "1/2" : "1/1";

    let phaseLabel: ReactNode = flow.findingColumns;
    if (kind === "pdf" && state.kind === "reading") {
        phaseLabel = uploading ? upload.uploading : upload.reading;
    }
    const showLine = file !== null && (reading || problem !== null);
    const limit = kind === "pdf" ? upload.pdfLimit : upload.csvLimit;
    const stripNote = kind === "pdf" ? flow.pdfGoesToAi : flow.nothingUploaded;
    const privacy = kind === "pdf" ? upload.privacyPdf : upload.worksWithNote;
    const retry =
        file !== null && (problem === "offline" || problem === "service" || problem === "cantOpen")
            ? () => onFile(file)
            : null;

    return (
        <ImportPage>
            <ImportBar step="upload" title={kind === "pdf" ? upload.pdfCard : upload.csvCard}>
                <Button onClick={onCancel} variant="outline">
                    {copy.cancel}
                </Button>
            </ImportBar>
            <ContextStrip
                leading={<Glyph className="text-muted-foreground flex-none" icon={SOURCE_ICON[source]} size={16} />}
                trailing={
                    <Button
                        className="text-app-label h-auto! max-w-full p-0! text-start whitespace-normal! underline underline-offset-2"
                        onClick={() => onKind(kind === "pdf" ? "csv" : "pdf")}
                        variant="ghost"
                    >
                        {kind === "pdf" ? flow.haveCsv : flow.havePdf}
                    </Button>
                }
            >
                <span className="flex flex-wrap items-baseline gap-x-2">
                    <b className="font-medium">{kind === "pdf" ? sources.pdf : upload.csvCard}</b>
                    <span className="text-muted-foreground wrap-break-word">{stripNote}</span>
                </span>
                <StepLine className="block pt-0.5" step="upload" />
            </ContextStrip>
            <div className="mt-4 grid min-w-0 items-start gap-4 @4xl:grid-cols-[minmax(0,1fr)_320px]">
                <div className="flex min-w-0 flex-col gap-4">
                    <Frame className="min-w-0">
                        <Frame.Header className="min-h-10">
                            <Frame.Title as="h2">{flow.yourFile}</Frame.Title>
                            <Frame.Action className="text-muted-foreground text-app-label! justify-self-end">
                                {limit}
                            </Frame.Action>
                        </Frame.Header>
                        <Frame.Panel>
                            <div className="p-4" {...(reading ? {} : drop.props)}>
                                <div
                                    className={`${DROPZONE} ${showLine ? "items-stretch border-solid p-4 text-start" : "h-64"} ${drop.over ? "border-primary bg-primary/10 ring-primary/22 border-solid ring-3" : ""} ${problem !== null && problem !== "aiOff" ? "border-app-warn/40" : ""}`}
                                >
                                    {showLine && file ? (
                                        <FileLine
                                            file={file}
                                            kind={kind}
                                            onRemove={onRemove}
                                            phaseLabel={phaseLabel}
                                            problem={problem}
                                            progress={progress}
                                            reading={reading}
                                        />
                                    ) : (
                                        <DropBody
                                            kind={kind}
                                            onCsvInstead={onCsvInstead}
                                            onFile={onFile}
                                            over={drop.over}
                                            problem={problem}
                                        />
                                    )}
                                </div>
                            </div>
                        </Frame.Panel>
                    </Frame>
                    {kind === "pdf" ? (
                        <Card title={flow.statementNeeds}>
                            <p className="text-app-label px-4 py-3 leading-5">
                                {upload.notPdfHint} {upload.problem.offlineHint}
                            </p>
                        </Card>
                    ) : (
                        <CsvNeeds />
                    )}
                </div>
                <div className="flex min-w-0 flex-col gap-4">
                    <DestinationCard accountId={intoAccountId} disabled={reading} onPick={onIntoAccount} />
                    <Card title={home.privacy}>
                        <p className="text-muted-foreground text-app-label px-4 py-3 leading-5 wrap-break-word">
                            {privacy}
                        </p>
                        {state.kind === "problem" && state.problem === "aiOff" && file ? (
                            <div className="flex flex-wrap gap-2 px-4 pb-4">
                                <Button onClick={() => onTurnOnAi(file)} size="sm">
                                    {upload.turnOn}
                                </Button>
                            </div>
                        ) : null}
                        {retry ? (
                            <div className="flex flex-wrap gap-2 px-4 pb-4">
                                <Button onClick={retry} size="sm" variant="outline">
                                    {copy.tryAgain}
                                </Button>
                            </div>
                        ) : null}
                    </Card>
                </div>
            </div>
        </ImportPage>
    );
}
