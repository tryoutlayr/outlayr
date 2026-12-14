import CheckIcon from "@hugeicons/core-free-icons/CheckIcon";
import Download01Icon from "@hugeicons/core-free-icons/Download01Icon";
import FileExportIcon from "@hugeicons/core-free-icons/File01Icon";
import SpreadsheetIcon from "@hugeicons/core-free-icons/Xls01Icon";
import { Button } from "panelui-web/button";
import { Dialog } from "panelui-web/dialog";
import { Field } from "panelui-web/field";
import { Input } from "panelui-web/input";
import { Tabs } from "panelui-web/tabs";
import { useId, useState } from "react";
import type { FormEvent, ReactNode } from "react";

import { Glyph } from "@/components/dashboard/accounts/glyph";
import { Checkbox } from "@/components/ui/checkbox";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { DialogContent } from "@/components/ui/dialog-content";

import type { Definition, Report } from "./model";
import { monthsIn, spanOf } from "./model";
import { MAX_ROLLING_MONTHS } from "./options";
import type { ReportWords } from "./words";

const SLUG_BREAK = /[^\p{L}\p{N}]+/gu;
const EDGE_DASH = /^-|-$/g;
const EXTENSION = /\.(csv|pdf)$/i;

export const slug = (name: string) => name.toLocaleLowerCase().replaceAll(SLUG_BREAK, "-").replaceAll(EDGE_DASH, "");

interface ModalProps {
    onClose: () => void;
    words: ReportWords;
}

function NameForm({
    action,
    initial,
    onClose,
    onSubmit,
    words,
    children,
}: ModalProps & {
    action: string;
    children?: React.ReactNode;
    initial: string;
    onSubmit: (name: string) => void;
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
        <>
            <Dialog.Body>
                <Field>
                    <Field.Label>{words.copy.saving.name}</Field.Label>
                    <Input
                        autoFocus
                        form={formId}
                        maxLength={80}
                        onChange={(event) => setName(event.target.value)}
                        value={name}
                    />
                </Field>
                {children}
            </Dialog.Body>
            <Dialog.Footer>
                <Button onClick={onClose} type="button" variant="secondary">
                    {words.copy.saving.cancel}
                </Button>
                <Button disabled={trimmed === ""} form={formId} type="submit">
                    {action}
                </Button>
            </Dialog.Footer>
            <form id={formId} onSubmit={submit} />
        </>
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
    const span = spanOf(definition.range, currentKey);
    const rolling = "last" in definition.range;
    const months = monthsIn(span);
    const canRoll = rolling || (span.to === currentKey && months <= MAX_ROLLING_MONTHS);
    const [keep, setKeep] = useState<"fixed" | "rolling">(rolling ? "rolling" : "fixed");
    const chosen: Definition = {
        ...definition,
        range: keep === "rolling" ? { last: months } : { from: span.from, to: span.to },
    };
    return (
        <Dialog onOpenChange={(next) => next || onClose()} open={open}>
            <DialogContent className="rounded-app-2xl" size="md" variant="plain">
                <Dialog.Header>
                    <Dialog.Title>{copy.saving.title}</Dialog.Title>
                </Dialog.Header>
                <NameForm
                    action={copy.saving.save.value}
                    initial={name}
                    onClose={onClose}
                    onSubmit={(next) => onSave(next, chosen)}
                    words={words}
                >
                    {canRoll ? (
                        <Field className="min-w-0">
                            <Field.Label>{copy.saving.dates}</Field.Label>
                            <Tabs className="min-w-0" onValueChange={setKeep} value={keep} variant="segmented">
                                <Tabs.List
                                    aria-label={copy.saving.dates.value}
                                    className="grid h-auto w-full min-w-0 grid-cols-2"
                                >
                                    <Tabs.Trigger
                                        className="h-auto min-w-0 py-1.5 leading-tight wrap-anywhere whitespace-normal"
                                        value="fixed"
                                    >
                                        {words.rangeName(span)}
                                    </Tabs.Trigger>
                                    <Tabs.Trigger
                                        className="h-auto min-w-0 py-1.5 leading-tight wrap-anywhere whitespace-normal"
                                        value="rolling"
                                    >
                                        {copy.saving.rolling({ count: String(months) })}
                                    </Tabs.Trigger>
                                </Tabs.List>
                            </Tabs>
                        </Field>
                    ) : null}
                    <div className="border-border divide-border flex flex-col divide-y border-t">
                        <Summary caption={copy.chips.rows.value} value={copy.dimensions[definition.rows].value} />
                        <Summary
                            caption={copy.chips.columns.value}
                            value={copy.groupings[definition.columns].name.value}
                        />
                        <Summary caption={copy.chips.measure.value} value={copy.measures[definition.measure].value} />
                        {canRoll ? null : <Summary caption={copy.range.label.value} value={words.rangeName(span)} />}
                        <Summary
                            caption={copy.accounts.label.value}
                            value={
                                definition.accounts.length > 0
                                    ? copy.accounts.count({ count: definition.accounts.length }).value
                                    : copy.accounts.all.value
                            }
                        />
                    </div>
                </NameForm>
            </DialogContent>
        </Dialog>
    );
}

function Summary({ caption, value }: { caption?: ReactNode; value: ReactNode }) {
    return (
        <div className="text-app-label flex items-start justify-between gap-4 py-2">
            {caption ? <span className="text-muted-foreground shrink-0">{caption}</span> : null}
            <span className="min-w-0 text-end font-medium wrap-break-word">{value}</span>
        </div>
    );
}

interface RenameDialogProps extends ModalProps {
    name: string;
    onRename: (name: string) => void;
    open: boolean;
}

export function RenameDialog({ name, onClose, onRename, open, words }: RenameDialogProps) {
    return (
        <Dialog onOpenChange={(next) => next || onClose()} open={open}>
            <DialogContent className="rounded-app-2xl" size="md" variant="plain">
                <Dialog.Header>
                    <Dialog.Title>{words.copy.renaming.title}</Dialog.Title>
                </Dialog.Header>
                <NameForm
                    action={words.copy.renaming.save.value}
                    initial={name}
                    onClose={onClose}
                    onSubmit={onRename}
                    words={words}
                />
            </DialogContent>
        </Dialog>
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
        <ConfirmDialog
            action={deleting.confirm}
            body={deleting.body}
            cancel={deleting.cancel}
            onAction={onDelete}
            onOpenChange={(next) => next || onClose()}
            open={open}
            title={deleting.title({ name })}
            tone="destructive"
        />
    );
}

export type ExportFormat = "csv" | "pdf";

export interface ExportJob {
    averages: boolean;
    entries: boolean;
    fileName: string;
    format: ExportFormat;
}

const option = (
    label: string,
    note: string,
    props: { checked: boolean; disabled?: boolean; onChange?: (on: boolean) => void }
) => (
    <label className="text-app-label flex min-h-9 items-center gap-2.5 py-1">
        <Checkbox checked={props.checked} disabled={props.disabled} onCheckedChange={props.onChange} />
        <span className="min-w-0 flex-1">{label}</span>
        <span className="text-muted-foreground text-app-caption text-end leading-4">{note}</span>
    </label>
);

interface ExportDialogProps extends ModalProps {
    columnsName: string;
    name: string;
    onExport: (job: ExportJob) => void;
    open: boolean;
    rangeName: string;
    report: Report;
}

const FORMAT_ROW =
    "hover:bg-app-hover aria-pressed:bg-app-fill focus-visible:ring-ring flex min-w-0 items-start gap-3 px-3 py-2.5 text-start outline-none focus-visible:ring-2";

export function ExportDialog({
    columnsName,
    name,
    onClose,
    onExport,
    open,
    rangeName,
    report,
    words,
}: ExportDialogProps) {
    const { exporting } = words.copy;
    const [format, setFormat] = useState<ExportFormat>("pdf");
    const [averages, setAverages] = useState(true);
    const [entries, setEntries] = useState(false);
    const [stem, setStem] = useState<string | null>(null);
    const defaultStem = `outlayr-${slug(name)}-${slug(rangeName)}`;
    const fileStem = stem ?? defaultStem;
    const pdf = format === "pdf";
    const tile = (value: ExportFormat, icon: typeof FileExportIcon, title: string, note: string) => (
        <button aria-pressed={format === value} className={FORMAT_ROW} onClick={() => setFormat(value)} type="button">
            <Glyph
                className={format === value ? "text-app-tint shrink-0" : "text-muted-foreground shrink-0"}
                icon={icon}
                size={20}
            />
            <span className="min-w-0 flex-1">
                <span className="text-app-body block font-medium">{title}</span>
                <span className="text-muted-foreground text-app-caption block leading-4">{note}</span>
            </span>
            {format === value ? <Glyph className="text-app-tint mt-0.5 shrink-0" icon={CheckIcon} size={16} /> : null}
        </button>
    );
    return (
        <Dialog onOpenChange={(next) => next || onClose()} open={open}>
            <DialogContent className="rounded-app-2xl" size="md" variant="plain">
                <Dialog.Header>
                    <Dialog.Title>{exporting.title({ name })}</Dialog.Title>
                </Dialog.Header>
                <Dialog.Body>
                    <div className="border-border divide-border rounded-app-md flex flex-col divide-y overflow-hidden border">
                        {tile("pdf", FileExportIcon, exporting.pdf.value, exporting.pdfNote.value)}
                        {tile("csv", SpreadsheetIcon, exporting.csv.value, exporting.csvNote.value)}
                    </div>
                    <div className="border-border divide-border flex flex-col divide-y border-t border-b">
                        {option(exporting.chart.value, exporting.chartNote.value, { checked: pdf, disabled: true })}
                        {option(
                            exporting.table.value,
                            exporting.tableNote({
                                columns: columnsName,
                                rows: String(report.rows.length),
                            }).value,
                            { checked: true, disabled: true }
                        )}
                        {option(exporting.averages.value, "", { checked: averages, onChange: setAverages })}
                        {option(exporting.entries.value, exporting.entriesNote({ count: report.entries }).value, {
                            checked: entries && !pdf,
                            disabled: pdf,
                            onChange: setEntries,
                        })}
                    </div>
                    <Field className="-mt-px">
                        <Field.Label>{exporting.fileName}</Field.Label>
                        <div className="flex items-center gap-2">
                            <Input
                                className="dash-figure flex-1"
                                onChange={(event) => setStem(event.target.value.replace(EXTENSION, ""))}
                                value={`${fileStem}.${format}`}
                            />
                        </div>
                    </Field>
                </Dialog.Body>
                <Dialog.Footer>
                    <Button onClick={onClose} type="button" variant="secondary">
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
                    >
                        <Glyph icon={Download01Icon} size={16} />
                        {exporting.run({ format: exporting[format].value })}
                    </Button>
                </Dialog.Footer>
            </DialogContent>
        </Dialog>
    );
}
