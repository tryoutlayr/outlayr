import Add01Icon from "@hugeicons/core-free-icons/Add01Icon";
import Cancel01Icon from "@hugeicons/core-free-icons/Cancel01Icon";
import CreditCardIcon from "@hugeicons/core-free-icons/CreditCardIcon";
import ReceiptTextIcon from "@hugeicons/core-free-icons/ReceiptTextIcon";
import { HugeiconsIcon } from "@hugeicons/react";
import type { ScanStatus } from "@outlayr/backend/confect/receiptScan.spec";
import { api } from "@outlayr/backend/convex/_generated/api";
import { AI_CONSENT_VERSION } from "@outlayr/money/contract";
import { fullAccountCaps } from "@outlayr/money/free-limits";
import { accountLook } from "@outlayr/money/ledger-log";
import { useEventListener, useOnUnmount } from "@outlayr/shared/lifecycle";
import { useRef, useState } from "react";
import type { ReactNode } from "react";
import { useIntlayer, useLocale } from "react-intlayer";

import { AiConsentActions, AiConsentPrompt } from "@/components/dashboard/ai-consent-prompt";
import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { AccountTile } from "@/components/ledger/tiles";
import { Button } from "@/components/ui/button";
import { DialogFrame } from "@/components/ui/dialog";
import { Field, FieldLabel } from "@/components/ui/field";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useProLocked } from "@/lib/account-state";
import { allowPlanScan, hasPlanScanConsent } from "@/lib/ai-consent";
import { convexClient } from "@/lib/convex";
import { openAccounts } from "@/lib/dashboard-series-ledger";
import { scanId, scanImage, scannedSeed } from "@/lib/installment-scan";
import { openPaywall } from "@/lib/paywall-trigger";

import type { AccountFlow } from "./flows";
import { Glyph } from "./glyph";

type Phase =
    | { kind: "consent" | "pick" }
    | { file: File; kind: "reading"; run: number }
    | { file: File; kind: "failed"; message: ReactNode; reason: typeof ScanStatus.Type };

function browserRegion() {
    try {
        return new Intl.Locale(navigator.language).region;
    } catch {
        return undefined;
    }
}

const imageIn = (items: Iterable<{ getAsFile?: () => File | null; type: string }> | FileList | null) => {
    for (const item of items ?? []) {
        const file = item instanceof File ? item : item.getAsFile?.();
        if (file && item.type.startsWith("image/")) {
            return file;
        }
    }
    return null;
};

function DropZone({ onChoose, onFile }: { onChoose: () => void; onFile: (file: File) => void }) {
    const { scan } = useIntlayer("dashboard-installments");
    const [over, setOver] = useState(false);
    return (
        <button
            className={`rounded-app-lg flex min-h-40 w-full flex-col items-center justify-center gap-2 px-6 py-8 text-center transition-colors ${over ? "bg-app-tint/5" : "hover:bg-app-fill"}`}
            onClick={onChoose}
            onDragLeave={() => setOver(false)}
            onDragOver={(event) => {
                event.preventDefault();
                setOver(true);
            }}
            onDrop={(event) => {
                event.preventDefault();
                setOver(false);
                const file = imageIn(event.dataTransfer.files);
                if (file) {
                    onFile(file);
                }
            }}
            type="button"
        >
            <HugeiconsIcon className="text-muted-foreground" icon={ReceiptTextIcon} size={24} strokeWidth={1.6} />
            <span className="text-app-label mt-1 font-medium">{scan.intro}</span>
            <span className="text-muted-foreground text-app-caption">{scan.drop}</span>
        </button>
    );
}

function AccountPick({
    cards,
    onPick,
    value,
}: {
    cards: ReturnType<typeof openAccounts>;
    onPick: (id: string) => void;
    value: string | null;
}) {
    const { scan } = useIntlayer("dashboard-installments");
    const chosen = cards.find((row) => row.localId === value);
    return (
        <Field className="gap-1.5">
            <FieldLabel>{scan.account}</FieldLabel>
            <Select
                items={cards.map((row) => ({ label: row.name, value: row.localId }))}
                onValueChange={(next) => next && onPick(next)}
                value={value}
            >
                <SelectTrigger>
                    {chosen ? <AccountTile account={accountLook(chosen)} size="sm" /> : null}
                    <SelectValue placeholder={scan.account.value} />
                </SelectTrigger>
                <SelectContent>
                    {cards.map((row) => (
                        <SelectItem key={row.localId} value={row.localId}>
                            <AccountTile account={accountLook(row)} size="sm" />
                            {row.name}
                        </SelectItem>
                    ))}
                </SelectContent>
            </Select>
        </Field>
    );
}

export function ScanDialog({
    accountId,
    onClose,
    onExited,
    onSwitch,
    open = true,
}: {
    accountId?: string;
    onClose: () => void;
    onExited?: () => void;
    onSwitch: (flow: AccountFlow) => void;
    open?: boolean;
}) {
    const { ledger } = useDashboard();
    const { locale } = useLocale();
    const { cancel, consent, scan } = useIntlayer("dashboard-installments");
    const { title: consentTitle } = useIntlayer("ai-consent");
    const { action } = useIntlayer("dashboard-voice");
    const { flows } = useIntlayer("dashboard-accounts");
    const locked = useProLocked();
    const accountsFull = fullAccountCaps(
        ledger.books.accounts
            .filter((row) => row.deletedAt === null)
            .map((row) => ({ kind: row.kind ?? "asset", name: row.name })),
        locked
    ).accounts;
    const cards = openAccounts(ledger.books).filter((row) => row.kind === "liability");
    const [picked, setPicked] = useState(
        cards.find((row) => row.localId === accountId)?.localId ?? cards[0]?.localId ?? null
    );
    const [phase, setPhase] = useState<Phase>(() => ({ kind: hasPlanScanConsent() ? "pick" : "consent" }));
    const input = useRef<HTMLInputElement>(null);
    const latest = useRef(0);
    const account = cards.find((row) => row.localId === picked) ?? null;

    const failures = {
        invalid: scan.failed.provider,
        invalidResponse: scan.failed.provider,
        notConfigured: scan.failed.notConfigured,
        notEntitled: scan.failed.notEntitled,
        ok: scan.failed.unclear,
        providerError: scan.failed.provider,
        rateLimited: scan.failed.rateLimited,
        unauthenticated: scan.failed.unauthenticated,
        unclear: scan.failed.unclear,
    } satisfies Record<typeof ScanStatus.Type, ReactNode>;

    const read = async (file: File) => {
        if (!account) {
            return;
        }
        if (!hasPlanScanConsent()) {
            setPhase({ kind: "consent" });
            return;
        }
        latest.current += 1;
        const run = latest.current;
        setPhase({ file, kind: "reading", run });
        const fail = (message: ReactNode, reason: typeof ScanStatus.Type) =>
            latest.current === run && setPhase({ file, kind: "failed", message, reason });
        const image = await scanImage(file);
        if (image === null) {
            fail(scan.failed.notImage, "invalid");
            return;
        }
        const result = await convexClient()
            .action(api.installmentScan.scan, {
                accounts: [account.name],
                captureId: scanId(file),
                aiConsent: AI_CONSENT_VERSION,
                currency: account.currency,
                image,
                language: locale,
                regionCode: browserRegion(),
                today: ledger.today,
            })
            .catch(() => null);
        if (latest.current !== run) {
            return;
        }
        if (result === null) {
            fail(navigator.onLine ? scan.failed.provider : scan.failed.offline, "providerError");
            return;
        }
        if (result.status !== "ok" || result.plan === null) {
            fail(failures[result.status], result.status);
            return;
        }
        const foreign = result.plan.currency !== null && result.plan.currency !== account.currency;
        if (foreign) {
            fail(
                scan.currency({ account: account.name, currency: account.currency, plan: result.plan.currency ?? "" }),
                "unclear"
            );
            return;
        }
        const seed = scannedSeed(result.plan, { currency: account.currency, id: account.localId });
        if (seed === null) {
            fail(scan.failed.unclear, "unclear");
            return;
        }
        onSwitch({ accountId: account.localId, kind: "purchase", seed });
    };

    // A scan still running when the dialog goes must not reopen a flow.
    useOnUnmount(() => {
        latest.current += 1;
    });

    const takesImage = phase.kind === "pick" || phase.kind === "failed";
    useEventListener(
        (listener) => {
            window.addEventListener("paste", listener);
            return () => window.removeEventListener("paste", listener);
        },
        (event: ClipboardEvent) => {
            if (!takesImage) {
                return;
            }
            const file = imageIn(event.clipboardData?.items ?? null);
            if (file) {
                event.preventDefault();
                void read(file);
            }
        }
    );

    const choose = () => input.current?.click();
    const createCard = () => {
        if (accountsFull) {
            onClose();
            openPaywall("accounts");
            return;
        }
        onSwitch({ kind: "create", type: "card" });
    };
    const back = () => {
        latest.current += 1;
        setPhase({ kind: "pick" });
    };

    let title: ReactNode = scan.title;
    let body: ReactNode = null;
    let footer: ReactNode;
    if (phase.kind === "consent") {
        title = consentTitle;
        body = (
            <AiConsentPrompt
                feature={consent.planScan}
                fine={consent.fine}
                sends={consent.planScanSends}
                showTitle={false}
            />
        );
        footer = (
            <AiConsentActions
                onAllow={() => {
                    allowPlanScan();
                    setPhase({ kind: "pick" });
                }}
                onDecline={onClose}
            />
        );
    } else if (cards.length === 0) {
        body = <p className="text-muted-foreground text-app-label">{scan.noCard}</p>;
        footer = (
            <>
                <Button onClick={onClose} type="button" variant="secondary">
                    {cancel}
                </Button>
                <Button onClick={createCard} type="button" variant="default">
                    <Glyph icon={Add01Icon} size={16} />
                    {flows.cardOrLoan}
                </Button>
            </>
        );
    } else if (phase.kind === "pick") {
        body = (
            <div className="flex flex-col gap-3">
                <AccountPick cards={cards} onPick={setPicked} value={picked} />
                <DropZone
                    onChoose={choose}
                    onFile={(file) => {
                        void read(file);
                    }}
                />
            </div>
        );
        footer = (
            <>
                <Button onClick={onClose} type="button" variant="secondary">
                    {cancel}
                </Button>
                <Button onClick={choose} type="button" variant="default">
                    {scan.choose}
                </Button>
            </>
        );
    } else if (phase.kind === "reading") {
        body = (
            <div className="flex min-h-10 items-center justify-between gap-3 border-y py-2">
                <output className="text-app-label">{scan.reading}</output>
                <Button className="text-muted-foreground gap-1" onClick={back} size="sm" type="button" variant="ghost">
                    <HugeiconsIcon icon={Cancel01Icon} size={15} />
                    {cancel}
                </Button>
            </div>
        );
    } else if (phase.kind === "failed") {
        body = (
            <div className="flex flex-col gap-3">
                <p className="text-app-warn text-app-label" role="alert">
                    {phase.message}
                </p>
                <div className="flex flex-wrap items-center justify-between gap-2">
                    <Button className="gap-1.5" onClick={back} size="sm" type="button" variant="ghost">
                        <HugeiconsIcon icon={CreditCardIcon} size={16} />
                        {scan.chooseAccount}
                    </Button>
                    {phase.reason === "notEntitled" ? (
                        <Button
                            className="gap-1.5"
                            onClick={() => {
                                onClose();
                                openPaywall("captures");
                            }}
                            size="sm"
                            type="button"
                            variant="ghost"
                        >
                            {action.plan}
                        </Button>
                    ) : null}
                    <Button className="gap-1.5" onClick={choose} size="sm" type="button" variant="ghost">
                        <HugeiconsIcon icon={ReceiptTextIcon} size={16} />
                        {scan.choose}
                    </Button>
                </div>
            </div>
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
            {body}
            <input
                accept="image/*"
                className="hidden"
                onChange={(event) => {
                    const file = imageIn(event.target.files);
                    event.target.value = "";
                    if (file) {
                        void read(file);
                    }
                }}
                ref={input}
                type="file"
            />
        </DialogFrame>
    );
}
