import Add01Icon from "@hugeicons/core-free-icons/Add01Icon";
import ArrowUpRight01Icon from "@hugeicons/core-free-icons/ArrowUpRight01Icon";
import Image01Icon from "@hugeicons/core-free-icons/Image01Icon";
import Pdf01Icon from "@hugeicons/core-free-icons/Pdf01Icon";
import { HugeiconsIcon } from "@hugeicons/react";
import { decimalsFor } from "@outlayr/money/currency";
import { parseReceipt } from "@outlayr/money/receipt";
import type { StoredReceipt } from "@outlayr/money/receipt";
import { unallocated } from "@outlayr/money/split";
import type { Allocation } from "@outlayr/money/split";
import { useRef, useState } from "react";
import type { ReactNode } from "react";
import { useIntlayer } from "react-intlayer";

import { useLedgerDb } from "@/components/dashboard/accounts/flows";
import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { useLedgerCommitter } from "@/components/dashboard/shell/ledger-committer";
import { entryFiles, FILE_TYPES, liveSplits, MAX_FILE_BYTES, MAX_FILES } from "@/lib/entry-record";
import type { EntryFile } from "@/lib/entry-record";
import type { Doc } from "@/lib/entry-writes";
import { recordBooks, useRecordBooks } from "@/lib/ledger-db";
import { useDisplayFormat } from "@/lib/ledger-settings";
import { photoSrc } from "@/lib/photo-src";
import { useUploadPhoto } from "@/lib/photo-upload";
import { attachedFile } from "@/lib/record-writes";
import { settleJob } from "@/lib/settle";

import { useCategoryName } from "../home/format";
import { useFileSubtitle, useFileTitle } from "./file-title";
import { FileViewer } from "./file-viewer-lazy";
import { SavedReceipt } from "./receipt-card";
import type { SplitEntry } from "./split-dialog";
import { SplitDialog } from "./split-dialog-lazy";
import { TagPicker } from "./tag-picker";

const isFileType = (type: string): type is (typeof FILE_TYPES)[number] => FILE_TYPES.some((each) => each === type);

const nowMs = () => Date.now();

function Heading({ children, end }: { children: ReactNode; end?: ReactNode }) {
    return (
        <div className="text-muted-foreground text-app-label flex items-center justify-between gap-3 pt-4 pb-2">
            <span>{children}</span>
            {end}
        </div>
    );
}

function Dot({ color }: { color: string | undefined }) {
    return <span aria-hidden className="size-2 shrink-0 rounded-full" style={{ backgroundColor: color }} />;
}

/** The split and files under an entry, read from the synced record tables. */
export function EntryRecord({ editable, entry: doc, merchant }: { editable: boolean; entry: Doc; merchant: string }) {
    const { ledger } = useDashboard();
    const { columns } = useIntlayer("dashboard-ledger");
    const books = useRecordBooks();
    const entry: SplitEntry = { ...doc, currency: doc.currency ?? ledger.currency };
    const parts = liveSplits(books, entry.localId);
    const files = entryFiles(books, entry.localId, entry.receipt);
    const unattached = files.some((file) => file.receipt) ? null : parseReceipt(entry.receipt);
    return (
        <div className="pb-2">
            <div className="border-border text-app-body flex min-h-11 w-full items-center gap-3 border-b py-2">
                <span className="text-muted-foreground w-24 shrink-0 text-left">{columns.tags}</span>
                <div className="flex min-w-0 flex-1 justify-end">
                    <TagPicker editable={editable} entryId={entry.localId} />
                </div>
            </div>
            <SplitSection editable={editable} entry={entry} parts={parts} />
            <FilesSection
                currency={entry.currency}
                editable={editable}
                entryId={entry.localId}
                files={files}
                merchant={merchant}
                receipt={unattached}
            />
        </div>
    );
}

function SplitSection({
    editable,
    entry,
    parts,
}: {
    editable: boolean;
    entry: SplitEntry;
    parts: readonly Allocation[];
}) {
    const { ledger } = useDashboard();
    const { detail, record } = useIntlayer("dashboard-transactions");
    const categoryName = useCategoryName();
    const { money } = useDisplayFormat();
    const [open, setOpen] = useState(false);
    const decimals = decimalsFor(entry.currency);
    const left = unallocated(entry.amount, parts, decimals);
    const dialog = open ? <SplitDialog entry={entry} onClose={() => setOpen(false)} parts={parts} /> : null;
    if (parts.length < 2) {
        return editable ? (
            <>
                <button
                    className="border-border text-app-body flex min-h-11 w-full items-center gap-3 border-b py-2"
                    onClick={() => setOpen(true)}
                    type="button"
                >
                    <span className="text-muted-foreground w-24 shrink-0 text-left">{record.split}</span>
                    <span className="text-muted-foreground ml-auto">{detail.off}</span>
                </button>
                {dialog}
            </>
        ) : null;
    }
    const summary = (
        <>
            <Heading
                end={
                    <span className={left === 0 ? undefined : "text-destructive"}>
                        {left === 0 ? record.balanced : record.offBy({ amount: money(Math.abs(left), entry.currency) })}
                    </span>
                }
            >
                {record.splitAcross({ count: parts.length })}
            </Heading>
            <ul className="flex flex-col pb-1">
                {parts.map((part, index) => {
                    const category = ledger.books.categories.find((each) => each.localId === part.categoryId);
                    return (
                        <li className="text-app-body flex min-h-7 items-center gap-2" key={index}>
                            <Dot color={category?.color ?? undefined} />
                            <span className="min-w-0 flex-1 truncate text-left">
                                {category ? categoryName({ id: category.localId, name: category.name ?? "" }) : ""}
                            </span>
                            <span className="font-mono font-medium tabular-nums">
                                {money(part.amount, entry.currency)}
                            </span>
                        </li>
                    );
                })}
            </ul>
        </>
    );
    return editable ? (
        <>
            <button className="block w-full text-left" onClick={() => setOpen(true)} type="button">
                {summary}
            </button>
            {dialog}
        </>
    ) : (
        summary
    );
}

type FileProblem = "full" | "tooLarge" | "unreadable" | "uploadFailed";

export function useAttachFile(entryId: string, files: readonly EntryFile[]) {
    const { record } = useIntlayer("dashboard-transactions");
    const db = useLedgerDb();
    const committer = useLedgerCommitter();
    const upload = useUploadPhoto();
    const [uploading, setUploading] = useState(false);
    const [problem, setProblem] = useState<FileProblem | null>(null);
    const attach = (file: File) => {
        if (files.length >= MAX_FILES) {
            return setProblem("full");
        }
        const { type } = file;
        if (!isFileType(type)) {
            return setProblem("unreadable");
        }
        if (file.size > MAX_FILE_BYTES) {
            return setProblem("tooLarge");
        }
        setProblem(null);
        setUploading(true);
        return settleJob(
            async () => {
                const imageKey = await upload(file, type);
                const row = attachedFile(recordBooks(db), entryId, { imageKey, name: file.name }, nowMs());
                await committer.commit([row], { failed: record.uploadFailed.value });
            },
            { done: () => setUploading(false), failed: () => setProblem("uploadFailed") }
        );
    };
    return { attach, problem, uploading };
}

function FilesSection({
    currency,
    editable,
    entryId,
    files,
    merchant,
    receipt,
}: {
    currency: string;
    editable: boolean;
    entryId: string;
    files: readonly EntryFile[];
    merchant: string;
    receipt: StoredReceipt | null;
}) {
    const { record } = useIntlayer("dashboard-transactions");
    const picker = useRef<HTMLInputElement>(null);
    const { attach, problem, uploading } = useAttachFile(entryId, files);
    const [viewing, setViewing] = useState<EntryFile | null>(null);
    if (!editable && files.length === 0 && receipt === null) {
        return null;
    }
    return (
        <>
            <Heading end={<span>{record.fileCount({ count: files.length, max: MAX_FILES })}</span>}>
                {record.files}
            </Heading>
            <ul className="flex flex-col gap-2">
                {receipt ? (
                    <li>
                        <SavedReceipt currency={currency} merchant={merchant} receipt={receipt} />
                    </li>
                ) : null}
                {files.map((file) => (
                    <li key={file.attachment.localId}>
                        <FileCard file={file} merchant={merchant} onOpen={() => setViewing(file)} />
                    </li>
                ))}
                {uploading ? (
                    <li>
                        <Card icon={Image01Icon} subtitle={null} title={record.uploading} />
                    </li>
                ) : null}
                {editable && !uploading && files.length < MAX_FILES ? (
                    <li>
                        <Card
                            icon={Add01Icon}
                            onPress={() => picker.current?.click()}
                            subtitle={record.addHint}
                            title={record.addFile}
                        />
                        <input
                            accept={FILE_TYPES.join(",")}
                            className="hidden"
                            onChange={(event) => {
                                const file = event.target.files?.[0];
                                event.target.value = "";
                                if (file) {
                                    void attach(file);
                                }
                            }}
                            ref={picker}
                            type="file"
                        />
                    </li>
                ) : null}
            </ul>
            {problem ? <p className="text-destructive text-app-label pt-2">{record[problem]}</p> : null}
            {viewing ? (
                <FileViewer
                    currency={currency}
                    editable={editable}
                    file={viewing}
                    merchant={merchant}
                    onClose={() => setViewing(null)}
                />
            ) : null}
        </>
    );
}

export function FileCard({ file, merchant, onOpen }: { file: EntryFile; merchant: string; onOpen: () => void }) {
    const title = useFileTitle(merchant)(file);
    const subtitle = useFileSubtitle()(file);
    const src = file.kind === "image" ? photoSrc(file.key) : undefined;
    return (
        <Card
            icon={file.kind === "pdf" ? Pdf01Icon : Image01Icon}
            image={src}
            onPress={file.key === null ? undefined : onOpen}
            subtitle={subtitle}
            title={title}
        />
    );
}

function Card({
    icon,
    image,
    onPress,
    subtitle,
    title,
}: {
    icon: typeof Image01Icon;
    image?: string;
    onPress?: () => void;
    subtitle: ReactNode;
    title: ReactNode;
}) {
    const body = (
        <>
            <span className="bg-app-fill text-muted-foreground rounded-app-sm flex size-12 shrink-0 items-center justify-center overflow-hidden">
                {image ? (
                    <img alt="" className="size-full object-cover" loading="lazy" src={image} />
                ) : (
                    <HugeiconsIcon icon={icon} size={18} />
                )}
            </span>
            <span className="flex min-w-0 flex-1 flex-col text-left">
                <span className="text-app-body truncate font-medium">{title}</span>
                {subtitle === null ? null : (
                    <span className="text-muted-foreground text-app-label truncate">{subtitle}</span>
                )}
            </span>
            {onPress ? (
                <HugeiconsIcon className="text-muted-foreground shrink-0" icon={ArrowUpRight01Icon} size={16} />
            ) : null}
        </>
    );
    const card = "border-border rounded-app-lg flex w-full items-center gap-3 border p-2";
    return onPress ? (
        <button className={`${card} hover:bg-muted/50`} onClick={onPress} type="button">
            {body}
        </button>
    ) : (
        <div className={card}>{body}</div>
    );
}
