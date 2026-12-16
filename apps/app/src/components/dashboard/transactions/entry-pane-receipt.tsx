import AlertCircleIcon from "@hugeicons/core-free-icons/AlertCircleIcon";
import ArrowUpRight01Icon from "@hugeicons/core-free-icons/ArrowUpRight01Icon";
import Attachment01Icon from "@hugeicons/core-free-icons/Attachment01Icon";
import Invoice03Icon from "@hugeicons/core-free-icons/Invoice03Icon";
import Tick02Icon from "@hugeicons/core-free-icons/Tick02Icon";
import { HugeiconsIcon } from "@hugeicons/react";
import { parseReceipt } from "@outlayr/money/receipt";
import { useRef, useState } from "react";
import { useIntlayer } from "react-intlayer";

import { useLedgerDb } from "@/components/dashboard/accounts/flows";
import { useLedgerCommitter } from "@/components/dashboard/shell/ledger-committer";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { entryFiles, FILE_TYPES, MAX_FILE_BYTES, MAX_FILES } from "@/lib/entry-record";
import type { EntryFile } from "@/lib/entry-record";
import { recordBooks, useRecordBooks } from "@/lib/ledger-db";
import { useDisplayFormat } from "@/lib/ledger-settings";
import { useUploadPhoto } from "@/lib/photo-upload";
import { attachedFile } from "@/lib/record-writes";
import { settleJob } from "@/lib/settle";

import { FileCard } from "./entry-record";
import { FileViewer } from "./file-viewer-lazy";
import { receiptMatches, receiptTotalOf } from "./review-evidence";

type FileProblem = "full" | "tooLarge" | "unreadable" | "uploadFailed";
const isFileType = (type: string): type is (typeof FILE_TYPES)[number] => FILE_TYPES.some((each) => each === type);

interface ReceiptSectionProps {
    amount: number;
    currency: string;
    editable: boolean;
    entryId: string;
    merchant: string;
    receiptText: string | null | undefined;
}

export function ReceiptSection({ amount, currency, editable, entryId, merchant, receiptText }: ReceiptSectionProps) {
    const words = useIntlayer("dashboard-review-desk");
    const { record } = useIntlayer("dashboard-transactions");
    const { money } = useDisplayFormat();
    const books = useRecordBooks();
    const [viewer, setViewer] = useState<EntryFile | null>(null);
    const receipt = parseReceipt(receiptText);
    if (receipt === null) {
        return null;
    }
    const receiptFile = entryFiles(books, entryId, receiptText).find((file) => file.receipt !== null);
    const total = receiptTotalOf(receipt);
    const matches = receiptMatches(amount, currency, receipt);
    const extras = [
        [record.subtotal, receipt.subtotal],
        [record.tax, receipt.tax],
        [record.tip, receipt.tip],
    ] as const;
    return (
        <section aria-label={words.receipt.value} className="mt-5">
            <div className="text-app-body flex items-center gap-2 font-medium">
                <HugeiconsIcon icon={Invoice03Icon} size={17} strokeWidth={1.8} />
                <span>{words.receipt}</span>
                <span className="grow" />
                {receiptFile === undefined ? null : (
                    <button
                        className="text-muted-foreground hover:text-app-ink rounded-app-sm text-app-label focus-visible:ring-ring/30 inline-flex items-center gap-1 outline-none focus-visible:ring-3"
                        onClick={() => setViewer(receiptFile)}
                        type="button"
                    >
                        {words.evidence.view}
                        <HugeiconsIcon aria-hidden icon={ArrowUpRight01Icon} size={14} />
                    </button>
                )}
            </div>
            <ul className="mt-2 flex flex-col">
                {receipt.items.map((item, index) => (
                    <li className="text-app-label flex min-h-7 items-center gap-3" key={index}>
                        <span className="min-w-0 flex-1 truncate">
                            {item.quantity === 1 ? item.name : `${item.quantity} × ${item.name}`}
                        </span>
                        <span className="font-mono tabular-nums">{money(item.price, currency)}</span>
                    </li>
                ))}
                {extras.map(([label, value]) =>
                    value === null ? null : (
                        <li
                            className="text-muted-foreground text-app-label flex min-h-7 items-center gap-3"
                            key={label.value}
                        >
                            <span className="flex-1">{label}</span>
                            <span className="font-mono tabular-nums">{money(value, currency)}</span>
                        </li>
                    )
                )}
            </ul>
            <div className="border-border text-app-label mt-1 flex min-h-9 items-center justify-between gap-3 border-t font-medium">
                <span>{words.evidence.total}</span>
                <span className="font-mono tabular-nums">{money(total, currency)}</span>
            </div>
            <p
                className={`text-app-label flex items-center gap-1.5 py-2 ${
                    matches ? "text-muted-foreground" : "text-app-warn"
                }`}
            >
                <HugeiconsIcon icon={matches ? Tick02Icon : AlertCircleIcon} size={14} />
                {matches ? words.evidence.matches : words.evidence.differs}
            </p>
            {viewer === null ? null : (
                <FileViewer
                    currency={currency}
                    editable={editable}
                    file={viewer}
                    merchant={merchant}
                    onClose={() => setViewer(null)}
                />
            )}
        </section>
    );
}

interface PaneFilesProps {
    currency: string;
    editable: boolean;
    entryId: string;
    merchant: string;
    receiptText: string | null | undefined;
}

export function PaneFiles({ currency, editable, entryId, merchant, receiptText }: PaneFilesProps) {
    const { record } = useIntlayer("dashboard-transactions");
    const db = useLedgerDb();
    const committer = useLedgerCommitter();
    const upload = useUploadPhoto();
    const books = useRecordBooks();
    const picker = useRef<HTMLInputElement>(null);
    const [uploading, setUploading] = useState(false);
    const [problem, setProblem] = useState<FileProblem | null>(null);
    const [viewing, setViewing] = useState<EntryFile | null>(null);
    const files = entryFiles(books, entryId, receiptText);
    if (!editable && files.length === 0) {
        return null;
    }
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
                const row = attachedFile(recordBooks(db), entryId, { imageKey, name: file.name }, Date.now());
                await committer.commit([row], { failed: record.uploadFailed.value });
            },
            { done: () => setUploading(false), failed: () => setProblem("uploadFailed") }
        );
    };
    return (
        <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
            {editable ? (
                <>
                    <button
                        className="text-app-ink rounded-app-sm hover:bg-app-hover focus-visible:ring-ring/30 text-app-label -ms-1.5 inline-flex items-center gap-2 px-1.5 py-1 font-medium outline-none focus-visible:ring-3 disabled:opacity-50"
                        disabled={uploading || files.length >= MAX_FILES}
                        onClick={() => picker.current?.click()}
                        type="button"
                    >
                        <HugeiconsIcon aria-hidden icon={Attachment01Icon} size={16} strokeWidth={1.8} />
                        {uploading ? record.uploading : record.addFile}
                    </button>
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
                </>
            ) : null}
            {files.length > 0 ? (
                <Popover>
                    <PopoverTrigger className="text-muted-foreground hover:text-app-ink rounded-app-sm text-app-caption focus-visible:ring-ring/30 font-mono tabular-nums underline-offset-4 outline-none hover:underline focus-visible:ring-3">
                        {record.fileCount({ count: String(files.length), max: String(MAX_FILES) })}
                    </PopoverTrigger>
                    <PopoverContent align="start" className="w-72 p-2" side="top" sideOffset={6}>
                        <ul className="flex flex-col gap-2">
                            {files.map((file) => (
                                <li key={file.attachment.localId}>
                                    <FileCard file={file} merchant={merchant} onOpen={() => setViewing(file)} />
                                </li>
                            ))}
                        </ul>
                    </PopoverContent>
                </Popover>
            ) : null}
            {problem === null ? null : (
                <p className="text-app-warn text-app-label w-full" role="alert">
                    {record[problem]}
                </p>
            )}
            {viewing === null ? null : (
                <FileViewer
                    currency={currency}
                    editable={editable}
                    file={viewing}
                    merchant={merchant}
                    onClose={() => setViewing(null)}
                />
            )}
        </div>
    );
}
