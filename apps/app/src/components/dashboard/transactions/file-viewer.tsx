import ArrowUpRight01Icon from "@hugeicons/core-free-icons/ArrowUpRight01Icon";
import Delete02Icon from "@hugeicons/core-free-icons/Delete02Icon";
import Pdf01Icon from "@hugeicons/core-free-icons/Pdf01Icon";
import { HugeiconsIcon } from "@hugeicons/react";
import { useIntlayer } from "react-intlayer";

import { useLedgerCommitter } from "@/components/dashboard/shell/ledger-committer";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogFooter, DialogHeader } from "@/components/ui/dialog";
import type { EntryFile } from "@/lib/entry-record";
import { removedFile } from "@/lib/record-writes";

import { useFileTitle } from "./file-title";
import { ReceiptLines } from "./receipt-card";
import { entryNotices } from "./use-delete";

const nowMs = () => Date.now();

export interface FileViewerProps {
    currency: string;
    editable: boolean;
    file: EntryFile;
    merchant: string;
    onClose: () => void;
}

export function FileViewer({ currency, editable, file, merchant, onClose }: FileViewerProps) {
    const { record } = useIntlayer("dashboard-transactions");
    const committer = useLedgerCommitter(entryNotices);
    const title = useFileTitle(merchant)(file);
    const src = file.key === null ? undefined : `/photos/${file.key}`;
    const remove = () => {
        onClose();
        committer.commitWithUndo([removedFile(file.attachment, nowMs())], {
            failed: record.removeFailed.value,
            text: record.fileRemoved.value,
        });
    };
    return (
        <Dialog onOpenChange={(open) => !open && onClose()} open>
            <DialogContent variant="inset" size="md">
                <DialogHeader title={title} />
                <DialogBody className="flex flex-col gap-4">
                    {file.kind === "image" && src ? (
                        <img
                            alt={title}
                            className="bg-app-fill rounded-app-lg h-[60vh] w-full object-contain"
                            src={src}
                        />
                    ) : null}
                    {file.kind === "pdf" && src ? (
                        <a
                            className="border-border rounded-app-lg text-app-body flex items-center gap-3 border p-3 font-medium"
                            href={src}
                            rel="noopener noreferrer"
                            target="_blank"
                        >
                            <HugeiconsIcon className="text-muted-foreground" icon={Pdf01Icon} size={18} />
                            {record.openPdf}
                            <HugeiconsIcon
                                className="text-muted-foreground ml-auto"
                                icon={ArrowUpRight01Icon}
                                size={16}
                            />
                        </a>
                    ) : null}
                    {file.receipt ? <ReceiptLines currency={currency} receipt={file.receipt} /> : null}
                </DialogBody>
                {editable ? (
                    <DialogFooter>
                        <Button look="panel" onClick={remove} type="button" variant="outline">
                            <HugeiconsIcon icon={Delete02Icon} size={14} />
                            {record.removeFile}
                        </Button>
                    </DialogFooter>
                ) : null}
            </DialogContent>
        </Dialog>
    );
}
