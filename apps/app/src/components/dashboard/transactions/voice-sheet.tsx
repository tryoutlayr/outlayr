import Cancel01Icon from "@hugeicons/core-free-icons/Cancel01Icon";
import Mic01Icon from "@hugeicons/core-free-icons/Mic01Icon";
import { HugeiconsIcon } from "@hugeicons/react";
import { decimalsFor } from "@outlayr/money/currency";
import { accountLook } from "@outlayr/money/ledger-log";
import { useEventListener, useOnUnmount, useWhen } from "@outlayr/shared/lifecycle";
import { Sheet } from "panelui-web/sheet";
import { useState, useSyncExternalStore } from "react";
import type { ReactNode } from "react";
import { useIntlayer, useLocale } from "react-intlayer";

import { useAccountFlows } from "@/components/dashboard/accounts/flows";
import { AiConsentActions, AiConsentPrompt } from "@/components/dashboard/ai-consent-prompt";
import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { useLedgerCommitter } from "@/components/dashboard/shell/ledger-committer";
import { AccountTile } from "@/components/ledger/tiles";
import { Button } from "@/components/ui/button";
import { SheetContent } from "@/components/ui/sheet-content";
import { SheetRow } from "@/components/ui/sheet-row";
import { parseAmount } from "@/lib/account-writes";
import { allowAi, useAiConsent } from "@/lib/ai-consent";
import { NEUTRAL_COLOR } from "@/lib/dashboard-series-ledger";
import { useDisplayFormat } from "@/lib/ledger-settings";
import { openPaywall } from "@/lib/paywall-trigger";
import { ledgerToday, promptLedger, resolveVoiceDraft } from "@/lib/voice-entry";
import type { ResolvedVoiceDraft } from "@/lib/voice-entry";
import { convexVoiceTransport, createVoiceTake } from "@/lib/voice-take";
import type { ArrivingDraft, VoiceFailure, VoiceTake } from "@/lib/voice-take";

import { useCategoryName, useDateFormat } from "../home/format";
import { useWide } from "../insights/use-wide";
import { useAddEntry } from "./entry-add";
import { useAddTransfer } from "./transfer-dialog";

function Line({ children, label }: { children: ReactNode; label: ReactNode }) {
    return (
        <SheetRow label={label} valueClassName="flex items-center justify-end gap-2 text-right">
            {children}
        </SheetRow>
    );
}

function Consent({ onAllow, onClose }: { onAllow: () => void; onClose: () => void }) {
    const voice = useIntlayer("dashboard-voice");
    return (
        <>
            <Sheet.Body className="pt-2">
                <AiConsentPrompt feature={voice.title} fine={voice.fine} sends={voice.voiceSends} showTitle={false} />
            </Sheet.Body>
            <Sheet.Footer className="flex-row *:flex-1">
                <AiConsentActions onAllow={onAllow} onDecline={onClose} />
            </Sheet.Footer>
        </>
    );
}

/** With `arriving`, a row waits for its field instead of showing an empty value the model may still fill. */
function Review({
    arriving,
    heard,
    resolved,
}: {
    arriving?: ArrivingDraft;
    heard: string;
    resolved: ResolvedVoiceDraft;
}) {
    const { ledger } = useDashboard();
    const voice = useIntlayer("dashboard-voice");
    const { detail, form } = useIntlayer("dashboard-transactions");
    const { transactions: columns } = useIntlayer("dashboard-home");
    const { money } = useDisplayFormat();
    const date = useDateFormat();
    const categoryName = useCategoryName();
    const accountOf = (id: string | null) => ledger.books.accounts.find((row) => row.localId === id);
    const draft = arriving?.draft;
    const arrived = {
        account: draft?.kind !== "entry" || draft.accountName !== null,
        category: draft?.kind !== "entry" || draft.categoryName !== null,
        date: arriving?.dated ?? true,
        from: draft?.kind !== "transfer" || draft.fromAccountName !== null,
        to: draft?.kind !== "transfer" || draft.toAccountName !== null,
    };
    if (resolved.kind === "transfer") {
        const { values } = resolved;
        const sent = parseAmount(values.sentText, decimalsFor(resolved.currency)) ?? 0;
        const side = (id: string | null) => {
            const account = accountOf(id);
            return account ? (
                <>
                    <AccountTile account={accountLook(account)} size="sm" />
                    <span className="truncate font-medium">{account.name}</span>
                </>
            ) : (
                <span className="text-muted-foreground">{columns.noAccount}</span>
            );
        };
        return (
            <>
                <p className="text-muted-foreground text-app-label">{voice.heard}</p>
                <p className="text-app-compact leading-snug">“{heard}”</p>
                <div>
                    <Line label={form.amount}>
                        <span className="font-mono font-medium tabular-nums">{money(sent, resolved.currency)}</span>
                    </Line>
                    {arrived.from ? <Line label={detail.from}>{side(values.fromId)}</Line> : null}
                    {arrived.to ? <Line label={detail.to}>{side(values.toId)}</Line> : null}
                    {arrived.date ? (
                        <Line label={form.date}>
                            <span className="font-mono tabular-nums">{date.full(values.dateText.slice(0, 10))}</span>
                        </Line>
                    ) : null}
                    {values.note.trim() ? (
                        <Line label={form.note}>
                            <span className="text-muted-foreground">{values.note}</span>
                        </Line>
                    ) : null}
                </div>
            </>
        );
    }
    const { values } = resolved;
    const category = ledger.books.categories.find((row) => row.localId === values.categoryId);
    const parent = category?.parentId ? ledger.books.categories.find((row) => row.localId === category.parentId) : null;
    const dot = (parent ?? category)?.color ?? NEUTRAL_COLOR;
    const account = accountOf(values.accountId);
    const amount = parseAmount(values.amountText, decimalsFor(values.currency)) ?? 0;
    return (
        <>
            <p className="text-muted-foreground text-app-label">{voice.heard}</p>
            <p className="text-app-compact leading-snug">“{heard}”</p>
            <div>
                <Line label={form.amount}>
                    <span className="font-mono font-medium tabular-nums">
                        {money(values.income ? amount : -amount, values.currency, "always")}
                    </span>
                </Line>
                {arrived.category ? (
                    <Line label={columns.columns.category}>
                        {category?.name ? (
                            <span className="min-w-0 truncate font-medium wrap-anywhere">
                                <span
                                    aria-hidden
                                    className="me-1.5 inline-block size-2 shrink-0 rounded-full align-middle"
                                    style={{ backgroundColor: dot }}
                                />
                                {categoryName({ id: category.localId, name: category.name })}
                            </span>
                        ) : (
                            <span className="text-muted-foreground wrap-anywhere">
                                {resolved.newCategory
                                    ? `${resolved.newCategory} · ${voice.newCategory.value}`
                                    : form.none}
                            </span>
                        )}
                    </Line>
                ) : null}
                {arrived.account ? (
                    <Line label={columns.columns.account}>
                        {account ? <AccountTile account={accountLook(account)} size="sm" /> : null}
                        <span className="truncate font-medium">{account?.name ?? columns.noAccount}</span>
                    </Line>
                ) : null}
                {arrived.date ? (
                    <Line label={form.date}>
                        <span className="font-mono tabular-nums">{date.full(values.dateText.slice(0, 10))}</span>
                    </Line>
                ) : null}
            </div>
        </>
    );
}

function useVoiceTake(start: boolean) {
    const committer = useLedgerCommitter();
    const { locale } = useLocale();
    const [take] = useState<VoiceTake>(() =>
        createVoiceTake(convexVoiceTransport(), () => {
            const ledger = committer.current();
            return {
                currency: ledger.currency,
                language: locale,
                ledger: promptLedger(ledger.books),
                today: ledgerToday(ledger, Date.now()),
            };
        })
    );
    const phase = useSyncExternalStore(take.subscribe, take.snapshot, take.snapshot);
    useWhen(start, () => {
        take.start();
        // Consent can be taken back in another tab while this one records.
        return take.cancel;
    });
    // A hidden tab keeps the mic open, so the take ends with what it heard.
    useEventListener(
        (listener) => {
            document.addEventListener("visibilitychange", listener);
            return () => document.removeEventListener("visibilitychange", listener);
        },
        () => {
            if (document.visibilityState === "hidden") {
                take.finish();
            }
        }
    );
    useOnUnmount(() => take.dispose());
    return { phase, take };
}

function VoiceBody({ onClose }: { onClose: () => void }) {
    const { ledger } = useDashboard();
    const { open } = useAccountFlows();
    const voice = useIntlayer("dashboard-voice");
    const consented = useAiConsent();
    const { phase, take } = useVoiceTake(consented);
    const addEntry = useAddEntry("voice");
    const addTransfer = useAddTransfer();
    const resolved = phase.kind === "review" ? resolveVoiceDraft(ledger, phase.sent, phase.draft, phase.at) : null;
    if (!consented) {
        return <Consent onAllow={allowAi} onClose={onClose} />;
    }
    const toForm = (draft: ResolvedVoiceDraft) => {
        onClose();
        open(draft.kind === "entry" ? { kind: "entry", seed: draft.values } : { kind: "transfer", seed: draft.values });
    };
    const save = (draft: ResolvedVoiceDraft) => {
        const problem = draft.kind === "entry" ? addEntry(draft.values) : addTransfer(draft.values);
        if (problem === null) {
            onClose();
        } else {
            toForm(draft);
        }
    };
    const failure = (reason: VoiceFailure) => voice.failed[reason];
    let status: ReactNode = null;
    let body: ReactNode = null;
    let foot: ReactNode = null;
    const close = (
        <Button onClick={onClose} type="button" variant="secondary">
            {voice.close}
        </Button>
    );
    const retry = (
        <Button onClick={take.start} type="button">
            {voice.action.retry}
        </Button>
    );
    switch (phase.kind) {
        case "idle": {
            body = <p className="text-muted-foreground text-app-label">{voice.hint}</p>;
            foot = (
                <>
                    {close}
                    {retry}
                </>
            );
            break;
        }
        case "starting": {
            status = (
                <span className="inline-flex items-center gap-2">
                    <HugeiconsIcon aria-hidden icon={Mic01Icon} size={17} strokeWidth={1.8} />
                    {voice.state.starting}
                </span>
            );
            body = <p className="text-muted-foreground text-app-label">{voice.hint}</p>;
            foot = close;
            break;
        }
        case "listening": {
            status = (
                <span className="inline-flex items-center gap-2">
                    <HugeiconsIcon aria-hidden icon={Mic01Icon} size={17} strokeWidth={1.8} />
                    {voice.state.listening}
                </span>
            );
            body =
                phase.partial === "" ? (
                    <p className="text-muted-foreground text-app-label">{voice.hint}</p>
                ) : (
                    <p className="text-app-title font-medium">{phase.partial}</p>
                );
            foot = (
                <>
                    {close}
                    <Button onClick={take.finish} type="button">
                        {voice.action.stop}
                    </Button>
                </>
            );
            break;
        }
        case "sending": {
            status = voice.state.thinking;
            if (phase.arriving) {
                const { arriving } = phase;
                body = (
                    <Review
                        arriving={arriving}
                        heard={phase.text ?? ""}
                        resolved={resolveVoiceDraft(ledger, arriving.sent, arriving.draft, arriving.at)}
                    />
                );
            } else {
                body = phase.text ? <p className="text-app-title font-medium">{phase.text}</p> : null;
            }
            foot = close;
            break;
        }
        case "failed": {
            status = failure(phase.reason);
            body = phase.heard ? <p className="text-muted-foreground text-app-label">“{phase.heard}”</p> : null;
            foot = (
                <>
                    {close}
                    {phase.reason === "notEntitled" ? (
                        <Button
                            onClick={() => {
                                onClose();
                                openPaywall("captures");
                            }}
                            type="button"
                            variant="secondary"
                        >
                            {voice.action.plan}
                        </Button>
                    ) : null}
                    {retry}
                </>
            );
            break;
        }
        case "review": {
            if (resolved === null) {
                break;
            }
            const gaps = resolved.gaps.length > 0;
            status = gaps ? voice.needsForm : null;
            body = <Review heard={phase.heard} resolved={resolved} />;
            foot = (
                <>
                    <Button onClick={() => toForm(resolved)} type="button" variant="secondary">
                        {voice.action.edit}
                    </Button>
                    <Button onClick={() => (gaps ? toForm(resolved) : save(resolved))} type="button">
                        {gaps ? voice.action.finish : voice.action.save}
                    </Button>
                </>
            );
            break;
        }
        default: {
            break;
        }
    }
    return (
        <>
            <Sheet.Body className="flex flex-col gap-3 pt-2">
                <p aria-live="polite" className="text-app-body min-h-6 font-medium empty:hidden">
                    {status}
                </p>
                {body}
            </Sheet.Body>
            {foot ? <Sheet.Footer className="flex-row *:flex-1">{foot}</Sheet.Footer> : null}
        </>
    );
}

/** The phone's voice flow on the web: nothing saves until Save, and Edit hands the draft to the form. */
export function VoiceSheet({ onClose, open }: { onClose: () => void; open: boolean }) {
    const wide = useWide();
    const voice = useIntlayer("dashboard-voice");
    return (
        <Sheet onOpenChange={(next) => (next ? undefined : onClose())} open={open} side={wide ? "right" : "bottom"}>
            <SheetContent className="flex min-h-0 flex-col" showClose={false} size={wide ? "auto" : "full"}>
                <div className="border-border flex min-h-[54px] shrink-0 items-center gap-2.5 border-b px-5">
                    <HugeiconsIcon
                        aria-hidden
                        className="text-app-ink shrink-0"
                        icon={Mic01Icon}
                        size={18}
                        strokeWidth={1.8}
                    />
                    <Sheet.Title className="text-app-body min-w-0 flex-1 truncate font-medium">
                        {voice.title}
                    </Sheet.Title>
                    <Sheet.Close
                        aria-label={voice.close.value}
                        className="text-muted-foreground hover:text-app-ink -me-2 grid size-8 shrink-0 place-items-center rounded-full transition-colors"
                    >
                        <HugeiconsIcon icon={Cancel01Icon} size={16} strokeWidth={2} />
                    </Sheet.Close>
                </div>
                {open ? <VoiceBody onClose={onClose} /> : null}
            </SheetContent>
        </Sheet>
    );
}
