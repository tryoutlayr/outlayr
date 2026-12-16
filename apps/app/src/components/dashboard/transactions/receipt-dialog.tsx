import File01Icon from "@hugeicons/core-free-icons/File01Icon";
import ImageAdd01Icon from "@hugeicons/core-free-icons/ImageAdd01Icon";
import { HugeiconsIcon } from "@hugeicons/react";
import { useEventListener, useOnMount } from "@outlayr/shared/lifecycle";
import { useRef, useState } from "react";
import type { ReactNode } from "react";
import { useIntlayer, useLocale } from "react-intlayer";

import type { AccountFlow } from "@/components/dashboard/accounts/flows";
import { AiConsentActions, AiConsentPrompt } from "@/components/dashboard/ai-consent-prompt";
import { useLedgerCommitter } from "@/components/dashboard/shell/ledger-committer";
import { Button } from "@/components/ui/button";
import { DialogFrame } from "@/components/ui/dialog";
import { allowAi, hasAiConsent } from "@/lib/ai-consent";
import { openPaywall } from "@/lib/paywall-trigger";
import { isReceiptFile, receiptImage, scanReceipt, scannedEntry } from "@/lib/receipt-scan";
import type { ScanFailure } from "@/lib/receipt-scan";

type Phase =
    | { file: File | null; kind: "consent" }
    | { kind: "pick" }
    | { file: File; kind: "preparing" }
    | { file: File; kind: "reading" }
    | { file: File | null; kind: "failed"; reason: ScanFailure };

const SECOND_TRY: ReadonlySet<ScanFailure> = new Set(["offline", "providerError", "invalidResponse", "rateLimited"]);

const fileIn = (items: Iterable<{ getAsFile?: () => File | null }> | FileList | null) => {
    for (const item of items ?? []) {
        const file = item instanceof File ? item : item.getAsFile?.();
        if (file && isReceiptFile(file)) {
            return file;
        }
    }
    return null;
};

function FileBox({ file }: { file: File }) {
    return (
        <div className="text-app-body flex min-h-12 items-center gap-2.5 border-y py-2">
            <HugeiconsIcon className="text-muted-foreground flex-none" icon={File01Icon} size={16} />
            <span className="min-w-0 flex-1 truncate">{file.name}</span>
        </div>
    );
}

function DropZone({ onChoose, onFile }: { onChoose: () => void; onFile: (file: File) => void }) {
    const { drop, limit } = useIntlayer("dashboard-receipt");
    const [over, setOver] = useState(false);
    return (
        <button
            className={`rounded-app-lg flex h-[180px] w-full flex-col items-center justify-center border border-dashed px-4 text-center transition-colors ${over ? "border-app-tint bg-app-tint/5" : "bg-app-fill border-app-ghost hover:border-app-edge"}`}
            onClick={onChoose}
            onDragLeave={() => setOver(false)}
            onDragOver={(event) => {
                event.preventDefault();
                setOver(true);
            }}
            onDrop={(event) => {
                event.preventDefault();
                setOver(false);
                const file = fileIn(event.dataTransfer.files);
                if (file) {
                    onFile(file);
                }
            }}
            type="button"
        >
            <HugeiconsIcon className="text-muted-foreground" icon={ImageAdd01Icon} size={22} />
            <span className="text-app-body mt-2.5 font-medium">{drop}</span>
            <span className="text-app-caption text-muted-foreground mt-1">{limit}</span>
        </button>
    );
}

export function ReceiptDialog({
    flow,
    onClose,
    onExited,
    onSwitch,
    open = true,
}: {
    flow: Extract<AccountFlow, { kind: "receipt" }>;
    onClose: () => void;
    onExited?: () => void;
    onSwitch: (flow: AccountFlow) => void;
    open?: boolean;
}) {
    const committer = useLedgerCommitter();
    const { locale } = useLocale();
    const words = useIntlayer("dashboard-receipt");
    const { action } = useIntlayer("dashboard-voice");
    const { title: consentTitle } = useIntlayer("ai-consent");
    const { cancel } = useIntlayer("dashboard-accounts").flows;
    const input = useRef<HTMLInputElement>(null);
    const latest = useRef(0);
    const mounted = useRef(false);
    const started = useRef(false);
    const [phase, setPhase] = useState<Phase>(() => {
        if (!hasAiConsent()) {
            return { file: flow.file ?? null, kind: "consent" };
        }
        return flow.file ? { file: flow.file, kind: "preparing" } : { kind: "pick" };
    });

    const failures = {
        invalid: words.failed.provider,
        invalidResponse: words.failed.provider,
        notConfigured: words.failed.notConfigured,
        notEntitled: words.failed.notEntitled,
        offline: words.failed.offline,
        providerError: words.failed.provider,
        rateLimited: words.failed.rateLimited,
        tooBig: words.failed.tooBig,
        unauthenticated: words.failed.unauthenticated,
        unclear: words.failed.unclear,
        unreadable: words.failed.unreadable,
    } satisfies Record<ScanFailure, ReactNode>;

    const byHand = () => onSwitch({ accountId: flow.accountId, kind: "entry" });

    const read = async (file: File) => {
        // Consent is checked again here: Settings can take it back while this dialog is open.
        if (!hasAiConsent()) {
            setPhase({ file, kind: "consent" });
            return;
        }
        latest.current += 1;
        const run = latest.current;
        const live = () => mounted.current && latest.current === run;
        setPhase({ file, kind: "preparing" });
        const image = await receiptImage(file);
        if (!live()) {
            return;
        }
        if (!image.ok) {
            setPhase({ file, kind: "failed", reason: image.reason });
            return;
        }
        setPhase({ file, kind: "reading" });
        const ledger = committer.current();
        const result = await scanReceipt(image.image, ledger, locale);
        if (!live()) {
            return;
        }
        if (!result.ok) {
            setPhase({ file, kind: "failed", reason: result.reason });
            return;
        }
        const scanned = scannedEntry(committer.current(), result.draft, {
            accountId: flow.accountId ?? null,
            at: Date.now(),
            fileName: file.name,
        });
        onSwitch({ accountId: flow.accountId, kind: "entry", scanned });
    };

    // A file dropped on the Add form starts once, and a scan still running when the dialog goes must not reopen a flow.
    useOnMount(() => {
        mounted.current = true;
        if (!started.current && phase.kind === "preparing") {
            started.current = true;
            void read(phase.file);
        }
        return () => {
            mounted.current = false;
        };
    });

    const takesFile = phase.kind === "pick" || phase.kind === "failed";
    useEventListener(
        (listener) => {
            window.addEventListener("paste", listener);
            return () => window.removeEventListener("paste", listener);
        },
        (event: ClipboardEvent) => {
            if (!takesFile) {
                return;
            }
            const file = fileIn(event.clipboardData?.items ?? null);
            if (file) {
                event.preventDefault();
                void read(file);
            }
        }
    );

    const choose = () => input.current?.click();
    const stop = () => {
        latest.current += 1;
        setPhase({ kind: "pick" });
    };

    let title: ReactNode = words.title;
    let body: ReactNode = null;
    let footer: ReactNode = null;
    if (phase.kind === "consent") {
        title = consentTitle;
        body = (
            <AiConsentPrompt
                feature={words.consent.feature}
                fine={words.consent.fine}
                sends={words.consent.sends}
                showTitle={false}
            />
        );
        footer = (
            <AiConsentActions
                onAllow={() => {
                    allowAi();
                    if (phase.file) {
                        void read(phase.file);
                    } else {
                        setPhase({ kind: "pick" });
                    }
                }}
                onDecline={byHand}
            />
        );
    } else if (phase.kind === "pick") {
        body = (
            <DropZone
                onChoose={choose}
                onFile={(file) => {
                    void read(file);
                }}
            />
        );
        footer = (
            <>
                <Button onClick={byHand} type="button" variant="secondary">
                    {words.byHand}
                </Button>
                <Button onClick={choose} type="button">
                    {words.choose}
                </Button>
            </>
        );
    } else if (phase.kind === "preparing" || phase.kind === "reading") {
        body = (
            <div className="flex flex-col gap-3">
                <FileBox file={phase.file} />
                <p aria-live="polite" className="text-app-label text-muted-foreground">
                    {phase.kind === "preparing" ? words.preparing : words.reading}
                </p>
            </div>
        );
        footer = (
            <>
                <Button onClick={stop} type="button" variant="secondary">
                    {cancel}
                </Button>
                <Button onClick={byHand} type="button">
                    {words.byHand}
                </Button>
            </>
        );
    } else {
        const { file, reason } = phase;
        body = (
            <div className="flex flex-col gap-3">
                {file ? <FileBox file={file} /> : null}
                <p className="text-app-warn text-app-label" role="alert">
                    {failures[reason]}
                </p>
            </div>
        );
        footer = (
            <>
                <Button onClick={byHand} type="button" variant="secondary">
                    {words.byHand}
                </Button>
                {reason === "notEntitled" ? (
                    <Button
                        onClick={() => {
                            onClose();
                            openPaywall("captures");
                        }}
                        type="button"
                        variant="secondary"
                    >
                        {action.plan}
                    </Button>
                ) : null}
                {file && SECOND_TRY.has(reason) ? (
                    <Button
                        onClick={() => {
                            void read(file);
                        }}
                        type="button"
                    >
                        {words.retry}
                    </Button>
                ) : null}
                <Button
                    onClick={choose}
                    type="button"
                    variant={file && SECOND_TRY.has(reason) ? "secondary" : "default"}
                >
                    {words.chooseAnother}
                </Button>
            </>
        );
    }

    return (
        <DialogFrame
            footer={footer}
            onOpenChange={(next) => (next ? null : onClose())}
            onOpenChangeComplete={(next) => (next ? null : onExited?.())}
            open={open}
            title={title}
        >
            <div className="flex flex-col gap-3">
                {body}
                <input
                    accept="image/*,application/pdf"
                    className="hidden"
                    onChange={(event) => {
                        const file = fileIn(event.target.files);
                        event.target.value = "";
                        if (file) {
                            void read(file);
                        }
                    }}
                    ref={input}
                    type="file"
                />
            </div>
        </DialogFrame>
    );
}
