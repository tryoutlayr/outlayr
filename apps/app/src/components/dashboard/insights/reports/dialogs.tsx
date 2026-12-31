import Download01Icon from "@hugeicons/core-free-icons/Download01Icon";
import { useId, useState } from "react";
import type { FormEvent, ReactNode } from "react";

import { Glyph } from "@/components/dashboard/accounts/glyph";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";

import type { Definition, Report } from "./model";
import { monthsIn, spanOf } from "./model";
import { MAX_ROLLING_MONTHS } from "./options";
import { SegmentedTabs } from "./segmented";
import type { ReportWords } from "./words";

const SLUG_BREAK = /[^\p{L}\p{N}]+/gu;
const EDGE_DASH = /^-|-$/g;
const EXTENSION = /\.(csv|pdf)$/i;

export const slug = (name: string) => name.toLocaleLowerCase().replaceAll(SLUG_BREAK, "-").replaceAll(EDGE_DASH, "");

interface ModalProps {
    onClose: () => void;
    words: ReportWords;
}

interface ReportDialogProps {
    children: ReactNode;
    description?: ReactNode;
    footer: ReactNode;
    onClose: () => void;
    open: boolean;
    role?: "dialog" | "alertdialog";
    showCloseButton?: boolean;
    title: ReactNode;
}

/** One dialog surface: title, body and footer share the same padding, with no panel inside a panel. */
export function ReportDialog({
    children,
    description,
    footer,
    onClose,
    open,
    role = "dialog",
    showCloseButton,
    title,
}: ReportDialogProps) {
    return (
        <Dialog onOpenChange={(next) => next || onClose()} open={open}>
            <DialogContent
                className="rounded-app-xl gap-0 p-5 sm:max-w-md"
                role={role}
                showCloseButton={showCloseButton}
            >
                <DialogHeader className="pe-8 pb-4">
                    <DialogTitle className="text-app-title leading-6 font-semibold wrap-anywhere">{title}</DialogTitle>
                    {description ? (
                        <DialogDescription className="text-muted-foreground text-app-body text-wrap">
                            {description}
                        </DialogDescription>
                    ) : null}
                </DialogHeader>
                {children}
                <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">{footer}</div>
            </DialogContent>
        </Dialog>
    );
}

function Field({ children, label }: { children: ReactNode; label: ReactNode }) {
    return (
        <label className="flex min-w-0 flex-col gap-1.5">
            <span className="text-muted-foreground text-app-label font-medium">{label}</span>
            {children}
        </label>
    );
}

function NameForm({
    action,
    children,
    initial,
    onClose,
    onSubmit,
    open,
    title,
    words,
}: ModalProps & {
    action: string;
    children?: ReactNode;
    initial: string;
    onSubmit: (name: string) => void;
    open: boolean;
    title: ReactNode;
}) {
    const [name, setName] = useState(initial);
    const formId = useId();
    const trimmed = name.trim();
    const submit = (event: FormEvent) => {
        event.preventDefault();
        if (trimmed !== "") {
            onSubmit(trimmed);
        }
    };
    return (
        <ReportDialog
            footer={
                <>
                    <Button onClick={onClose} type="button" variant="outline">
                        {words.copy.saving.cancel}
                    </Button>
                    <Button disabled={trimmed === ""} form={formId} type="submit" variant="default">
                        {action}
                    </Button>
                </>
            }
            onClose={onClose}
            open={open}
            title={title}
        >
            <form className="flex flex-col gap-4" id={formId} onSubmit={submit}>
                <Field label={words.copy.saving.name}>
                    <Input autoFocus maxLength={80} onChange={(event) => setName(event.target.value)} value={name} />
                </Field>
                {children}
            </form>
        </ReportDialog>
    );
}

interface SaveDialogProps extends ModalProps {
    currentKey: string;
    definition: Definition;
    name: string;
    onSave: (name: string, definition: Definition) => void;
    open: boolean;
}

export function SaveDialog({ currentKey, definition, name, onClose, onSave, open, words }: SaveDialogProps) {
    const { copy } = words;
    const rolling = "last" in definition.range;
    const [keep, setKeep] = useState<"fixed" | "rolling">(rolling ? "rolling" : "fixed");
    const span = spanOf(definition.range, currentKey);
    const months = monthsIn(span);
    const canRoll = rolling || (span.to === currentKey && months <= MAX_ROLLING_MONTHS);
    const chosen: Definition = {
        ...definition,
        range: keep === "rolling" ? { last: months } : { from: span.from, to: span.to },
    };
    return (
        <NameForm
            action={copy.saving.save.value}
            initial={name}
            onClose={onClose}
            onSubmit={(next) => onSave(next, chosen)}
            open={open}
            title={copy.saving.title}
            words={words}
        >
            {canRoll ? (
                <div className="flex min-w-0 flex-col gap-1.5">
                    <span className="text-muted-foreground text-app-label font-medium">{copy.saving.dates}</span>
                    <SegmentedTabs
                        ariaLabel={copy.saving.dates.value}
                        full
                        onChange={setKeep}
                        options={[
                            { label: words.rangeName(span), value: "fixed" },
                            { label: copy.saving.rolling({ count: String(months) }), value: "rolling" },
                        ]}
                        value={keep}
                    />
                </div>
            ) : null}
        </NameForm>
    );
}

interface RenameDialogProps extends ModalProps {
    name: string;
    onRename: (name: string) => void;
    open: boolean;
}

export function RenameDialog({ name, onClose, onRename, open, words }: RenameDialogProps) {
    return (
        <NameForm
            action={words.copy.renaming.save.value}
            initial={name}
            onClose={onClose}
            onSubmit={onRename}
            open={open}
            title={words.copy.renaming.title}
            words={words}
        />
    );
}

interface DeleteDialogProps extends ModalProps {
    name: string;
    onDelete: () => void;
    open: boolean;
}

export function DeleteDialog({ name, onClose, onDelete, open, words }: DeleteDialogProps) {
    const { deleting } = words.copy;
    return (
        <ReportDialog
            footer={
                <>
                    <Button onClick={onClose} type="button" variant="ghost">
                        {deleting.cancel}
                    </Button>
                    <Button onClick={onDelete} type="button" variant="destructive">
                        {deleting.confirm}
                    </Button>
                </>
            }
            onClose={onClose}
            open={open}
            title={deleting.title({ name })}
        >
            <p className="text-muted-foreground text-app-body leading-5">{deleting.body}</p>
        </ReportDialog>
    );
}

export type ExportFormat = "csv" | "pdf";

export interface ExportJob {
    averages: boolean;
    entries: boolean;
    fileName: string;
    format: ExportFormat;
}

interface ExportOptionProps {
    checked: boolean;
    disabled?: boolean;
    label: string;
    onChange?: (on: boolean) => void;
}

function ExportOption({ checked, disabled, label, onChange }: ExportOptionProps) {
    return (
        <label className="border-border flex min-h-11 items-center justify-between gap-3 border-b py-2 last:border-b-0">
            <span className="text-app-body min-w-0 flex-1">{label}</span>
            <Checkbox checked={checked} disabled={disabled} onCheckedChange={(next) => onChange?.(next === true)} />
        </label>
    );
}

interface ExportDialogProps extends ModalProps {
    columnsName: string;
    name: string;
    onExport: (job: ExportJob) => void;
    open: boolean;
    rangeName: string;
    report: Report;
}

export function ExportDialog({ name, onClose, onExport, open, rangeName, report, words }: ExportDialogProps) {
    const { exporting } = words.copy;
    const [format, setFormat] = useState<ExportFormat>("pdf");
    const [averages, setAverages] = useState(true);
    const [entries, setEntries] = useState(false);
    const [stem, setStem] = useState<string | null>(null);
    const defaultStem = `outlayr-${slug(name)}-${slug(rangeName)}`;
    const fileStem = stem ?? defaultStem;
    const pdf = format === "pdf";
    return (
        <ReportDialog
            footer={
                <>
                    <Button onClick={onClose} type="button" variant="outline">
                        {exporting.cancel}
                    </Button>
                    <Button
                        disabled={fileStem.trim() === ""}
                        onClick={() =>
                            onExport({
                                averages,
                                entries: entries && !pdf,
                                fileName: `${fileStem.trim()}.${format}`,
                                format,
                            })
                        }
                        type="button"
                        variant="default"
                    >
                        <Glyph icon={Download01Icon} size={16} />
                        {exporting.run({ format: exporting[format].value })}
                    </Button>
                </>
            }
            onClose={onClose}
            open={open}
            title={exporting.title({ name })}
        >
            <div className="flex flex-col gap-4">
                <SegmentedTabs
                    ariaLabel={exporting.format.value}
                    full
                    onChange={setFormat}
                    options={[
                        { label: exporting.pdf, value: "pdf" },
                        { label: exporting.csv, value: "csv" },
                    ]}
                    value={format}
                />
                <Field label={exporting.fileName}>
                    <Input
                        className="dash-figure"
                        onChange={(event) => setStem(event.target.value.replace(EXTENSION, ""))}
                        value={fileStem}
                    />
                </Field>
                <div className="border-border border-t">
                    <ExportOption checked={pdf} disabled label={exporting.chart.value} />
                    <ExportOption checked disabled label={exporting.table.value} />
                    <ExportOption checked={averages} label={exporting.averages.value} onChange={setAverages} />
                    <ExportOption
                        checked={entries && !pdf}
                        disabled={pdf}
                        label={exporting.entriesNote({ count: report.entries }).value}
                        onChange={setEntries}
                    />
                </div>
            </div>
        </ReportDialog>
    );
}
