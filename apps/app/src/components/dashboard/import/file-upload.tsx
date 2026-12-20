import Note01Icon from "@hugeicons/core-free-icons/Note01Icon";
import Pdf02Icon from "@hugeicons/core-free-icons/Pdf02Icon";
import Upload04Icon from "@hugeicons/core-free-icons/Upload04Icon";
import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { useIntlayer } from "react-intlayer";

import { Glyph } from "@/components/dashboard/accounts/glyph";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

import type { Upload, UploadProblem } from "./file-flow";
import { AccountPick, NONE } from "./file-parts";
import { FileShell, fileSteps, railSteps, SectionTitle, StepTitle, useFileStepLabels } from "./file-shell";
import { DROPZONE, DropTile, FilePicker, fileSize, SOURCE_ICON, useFileDrop } from "./parts";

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
            case "tooLarge": {
                return { hint: problem.tooLargeHint, title: problem.tooLargeTitle };
            }
            case "noRows": {
                return { hint: problem.noRowsHint, title: problem.noRowsTitle };
            }
            case "fewColumns": {
                return { hint: problem.fewColumnsHint, title: problem.fewColumnsTitle };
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
                return { hint: problem.overLimitText, title: problem.overLimitHint };
            }
            case "offline": {
                return { hint: problem.offlineHint, title: problem.offline };
            }
            case "cantOpen": {
                return { hint: problem.cantOpenHint, title: problem.cantOpen };
            }
            default: {
                return {
                    hint: kind === "pdf" ? problem.serviceText : upload.notCsvHint,
                    title: problem.serviceTitle,
                };
            }
        }
    };
}

function Choose({ kind, open }: { kind: Kind; open: () => void }) {
    const { upload } = useIntlayer("dashboard-import");
    return (
        <Button className="mt-4 max-sm:min-h-11" onClick={open} type="button" variant="default">
            <Glyph icon={kind === "pdf" ? Pdf02Icon : Note01Icon} size={16} />
            {kind === "pdf" ? upload.choosePdf : upload.chooseCsv}
        </Button>
    );
}

function RequirementRow({ className = "", label, value }: { className?: string; label: ReactNode; value: ReactNode }) {
    return (
        <div className={cn("flex min-h-9 items-center gap-3 py-1.5", className)}>
            <dt className="text-muted-foreground flex-none">{label}</dt>
            <dd className="text-app-ink ms-auto min-w-0 text-end wrap-anywhere">{value}</dd>
        </div>
    );
}

function Requirements({ kind, phoneHidden }: { kind: Kind; phoneHidden: boolean }) {
    const { upload } = useIntlayer("dashboard-import");
    return (
        <div className={cn("mt-6", phoneHidden && "max-sm:hidden")}>
            <SectionTitle>{kind === "pdf" ? upload.statementRequirements : upload.csvRequirements}</SectionTitle>
            <dl className="divide-app-rule border-app-rule flex flex-col divide-y border-y">
                {kind === "pdf" ? (
                    <>
                        <RequirementRow label={upload.file} value={upload.requirementFileValue} />
                        <RequirementRow label={upload.size} value={upload.sizeNeed} />
                        <RequirementRow
                            label={upload.requirementConnection}
                            value={upload.requirementConnectionValue}
                        />
                    </>
                ) : (
                    <>
                        <RequirementRow label={upload.columns} value={upload.columnsNeed} />
                        <RequirementRow className="max-sm:hidden" label={upload.rows} value={upload.rowsNeed} />
                        <RequirementRow label={upload.amounts} value={upload.amountsNeed} />
                    </>
                )}
            </dl>
        </div>
    );
}

function Privacy({ kind }: { kind: Kind }) {
    const { home, upload } = useIntlayer("dashboard-import");
    return (
        <div className="mt-6">
            <SectionTitle>{home.privacy}</SectionTitle>
            <p className="text-app-ink text-app-label leading-5 wrap-anywhere">
                {kind === "pdf" ? upload.privacyPdf : upload.privacyCsv}
            </p>
        </div>
    );
}

function IntoAccount({
    accountId,
    disabled,
    onPick,
}: {
    accountId: string | null;
    disabled: boolean;
    onPick: (value: string | null) => void;
}) {
    const { match } = useIntlayer("dashboard-import");
    return (
        <div className="min-w-0">
            <h3 className="text-app-label text-app-ink mb-2 font-semibold">{match.intoAccount}</h3>
            <AccountPick
                disabled={disabled}
                extra={[{ label: match.none.value, value: NONE }]}
                onPick={(value) => onPick(value === NONE ? null : value)}
                plain
                placeholder={match.intoAccount.value}
                value={accountId ?? NONE}
            />
        </div>
    );
}

function RowAction({
    kind,
    onFile,
    onRemove,
    problem,
}: {
    kind: Kind;
    onFile: (file: File) => void;
    onRemove: () => void;
    problem: UploadProblem | null;
}) {
    const { flow, match } = useIntlayer("dashboard-import");
    if (problem === null) {
        return null;
    }
    if (problem === "offline" || problem === "service" || problem === "aiOff") {
        return (
            <FilePicker accept={ACCEPT[kind]} onFile={onFile}>
                {(open) => (
                    <Button
                        className="text-muted-foreground hover:text-app-ink -me-2 max-sm:min-h-11"
                        onClick={open}
                        size="sm"
                        type="button"
                        variant="ghost"
                    >
                        {match.chooseDifferent}
                    </Button>
                )}
            </FilePicker>
        );
    }
    return (
        <Button
            className="text-muted-foreground hover:text-app-ink -me-2 max-sm:min-h-11"
            onClick={onRemove}
            size="sm"
            type="button"
            variant="ghost"
        >
            {flow.remove}
        </Button>
    );
}

function ProblemActions({
    file,
    kind,
    onCsvInstead,
    onDifferentFile,
    onFile,
    onTurnOnAi,
    problem,
}: {
    file: File;
    kind: Kind;
    onCsvInstead: () => void;
    onDifferentFile: () => void;
    onFile: (file: File) => void;
    onTurnOnAi: (file: File) => void;
    problem: UploadProblem;
}) {
    const { match, retry, upload } = useIntlayer("dashboard-import");
    if (problem === "overLimit") {
        return (
            <>
                <Button
                    className="max-sm:min-h-11"
                    render={<Link search={{ reason: "import" }} to="/settings/plan" />}
                    variant="ghost"
                >
                    {upload.viewPlan}
                </Button>
                <Button className="max-sm:min-h-11" onClick={onCsvInstead} type="button" variant="default">
                    {upload.importCsvInstead}
                </Button>
            </>
        );
    }
    if (problem === "aiOff") {
        return (
            <Button className="max-sm:min-h-11" onClick={() => onTurnOnAi(file)} type="button" variant="default">
                {upload.turnOn}
            </Button>
        );
    }
    if (problem === "offline" || problem === "service" || problem === "cantOpen") {
        return (
            <Button className="max-sm:min-h-11" onClick={() => onFile(file)} type="button" variant="default">
                {retry}
            </Button>
        );
    }
    return (
        <FilePicker accept={ACCEPT[kind]} onFile={onDifferentFile}>
            {(open) => (
                <Button className="max-sm:min-h-11" onClick={open} type="button" variant="default">
                    {match.chooseDifferent}
                </Button>
            )}
        </FilePicker>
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
    const { flow, steps, upload } = copy;
    const problemCopy = upload.problem;
    const stepLabels = useFileStepLabels();
    const drop = useFileDrop(onFile);
    const file = state.kind === "idle" ? null : state.file;
    const problem = state.kind === "problem" ? state.problem : null;
    const reading = state.kind === "reading";
    const uploading = kind === "pdf" && state.kind === "reading" && state.phase === "uploading";
    const source = kind === "pdf" ? "pdf" : "csv";
    const order = fileSteps(kind);
    const rail = railSteps(order, "upload", stepLabels);
    const problemText = useProblemText();
    const detail = problem === null ? null : problemText(kind, problem);

    let meta: ReactNode = kind === "pdf" ? upload.pdfLimit : upload.csvLimit;
    if (file !== null) {
        let status: ReactNode = problem === "overLimit" ? problemCopy.overLimit : upload.notReadMeta;
        if (reading) {
            status = upload.inProgress;
        }
        meta = (
            <>
                {fileSize(file.size)} · {status}
            </>
        );
    }
    const idleName = kind === "pdf" ? upload.pdfCard : upload.csvCard;
    const idleDrop = kind === "pdf" ? upload.dropPdf : upload.dropCsv;
    const overDrop = kind === "pdf" ? upload.dropToReadPdf : upload.dropToRead;
    const fileIdentity = {
        mark: <Glyph className="text-app-ink" icon={SOURCE_ICON[source]} size={26} />,
        meta,
        name: file === null ? idleName : file.name,
    };
    const hideRailAccount = problem === "overLimit";
    const details = (
        <div className="flex min-w-0 flex-col gap-5">
            {hideRailAccount ? null : (
                <IntoAccount accountId={intoAccountId} disabled={reading} onPick={onIntoAccount} />
            )}
            <button
                className="border-app-rule text-app-label hover:text-app-ink focus-visible:ring-app-tint/30 rounded-app-sm border-t pt-4 text-start font-medium outline-none focus-visible:ring-2 max-sm:min-h-11"
                onClick={() => (kind === "pdf" ? onCsvInstead() : onKind("pdf"))}
                type="button"
            >
                {kind === "pdf" ? upload.importCsvInstead : upload.readBankStatement}
            </button>
        </div>
    );

    let statusTitle: ReactNode = null;
    let statusHint: ReactNode = null;
    if (reading) {
        if (kind === "pdf") {
            statusTitle = uploading ? upload.uploading : upload.reading;
        } else {
            statusTitle = upload.findingColumns;
            statusHint = upload.readingCsvHint;
        }
    } else if (detail !== null) {
        statusTitle = detail.title;
        statusHint = detail.hint;
    }

    return (
        <FileShell
            details={details}
            file={fileIdentity}
            onBack={onCancel}
            onCancel={onCancel}
            phoneTitle={steps.upload}
            step="upload"
            steps={rail}
            summary={{
                meta: flow.stepCount({ n: 1, total: order.length }),
                name: fileIdentity.name,
            }}
        >
            <StepTitle>{steps.upload}</StepTitle>
            {state.kind === "idle" ? (
                <FilePicker accept={ACCEPT[kind]} onFile={onFile}>
                    {(open) => (
                        <div
                            {...drop.props}
                            className={cn(
                                DROPZONE,
                                "focus-within:outline-primary min-h-[188px] px-4 py-8 focus-within:outline-2 focus-within:-outline-offset-2",
                                drop.over
                                    ? "border-primary bg-primary/6 outline-primary outline-2 -outline-offset-2"
                                    : "border-app-strong"
                            )}
                        >
                            {drop.over ? null : <DropTile icon={Upload04Icon} over={drop.over} />}
                            <b className="text-app-title leading-5 font-semibold">{drop.over ? overDrop : idleDrop}</b>
                            <small className="text-muted-foreground text-app-label mt-1.5 block leading-5">
                                {kind === "pdf" ? upload.dropPdfHint : upload.dropCsvHint}
                            </small>
                            {drop.over ? null : <Choose kind={kind} open={open} />}
                        </div>
                    )}
                </FilePicker>
            ) : (
                <div>
                    {file === null ? null : (
                        <div className="border-app-rule flex min-h-[60px] items-center gap-3 border-b py-3">
                            <Glyph className="text-app-ink flex-none" icon={SOURCE_ICON[kind]} size={24} />
                            <div className="min-w-0 flex-1">
                                <b className="text-app-body block leading-5 font-medium wrap-anywhere">{file.name}</b>
                                <small className="text-muted-foreground text-app-label block leading-5">
                                    {reading
                                        ? `${fileSize(file.size)} · ${upload.inProgress}`
                                        : `${fileSize(file.size)} · ${problem === "overLimit" ? problemCopy.overLimit : upload.notReadMeta}`}
                                </small>
                            </div>
                            <RowAction kind={kind} onFile={onFile} onRemove={onRemove} problem={problem} />
                        </div>
                    )}
                    {statusTitle === null ? null : (
                        <div className="border-app-rule flex min-w-0 flex-wrap items-center gap-x-4 gap-y-2 border-b py-3">
                            <div className="min-w-0 flex-1">
                                <b className="text-app-body block leading-5 font-medium">{statusTitle}</b>
                                {statusHint === null ? null : (
                                    <small className="text-muted-foreground text-app-label block leading-5">
                                        {statusHint}
                                    </small>
                                )}
                            </div>
                            {file !== null && problem !== null ? (
                                <div className="flex flex-wrap items-center gap-2 max-sm:w-full [&_button]:max-sm:min-h-11">
                                    <ProblemActions
                                        file={file}
                                        kind={kind}
                                        onCsvInstead={onCsvInstead}
                                        onDifferentFile={onRemove}
                                        onFile={onFile}
                                        onTurnOnAi={onTurnOnAi}
                                        problem={problem}
                                    />
                                </div>
                            ) : null}
                        </div>
                    )}
                </div>
            )}
            {problem === null || reading ? (
                <div className="mt-5 min-w-0 @min-[56rem]:hidden">
                    <IntoAccount accountId={intoAccountId} disabled={reading} onPick={onIntoAccount} />
                </div>
            ) : null}
            <Requirements kind={kind} phoneHidden={problem !== null} />
            <Privacy kind={kind} />
        </FileShell>
    );
}
