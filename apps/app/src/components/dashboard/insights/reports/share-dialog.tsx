import Copy01Icon from "@hugeicons/core-free-icons/Copy01Icon";
import { LANGUAGES } from "@outlayr/shared/i18n";
import { useOnChange, useTimers } from "@outlayr/shared/lifecycle";
import { useId, useRef, useState } from "react";
import type { ReactNode } from "react";
import { useLocale } from "react-intlayer";

import { Glyph } from "@/components/dashboard/accounts/glyph";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { SwapText } from "@/components/ui/swap-text";
import { Switch } from "@/components/ui/switch";
import { useNumberLocale } from "@/lib/exchange-locale";
import { settleJob } from "@/lib/settle";
import { cn } from "@/lib/utils";

import { ReportDialog } from "./dialogs";
import { lifetimeOf, sharedUrl } from "./links";
import type { Lifetime, SharedLink } from "./links";
import { monthsOf } from "./reading";
import { SegmentedTabs } from "./segmented";
import { sharePrivacy } from "./share";
import type { SharedReport } from "./share";
import type { ReportWords } from "./words";

const COPIED_MS = 2000;
const LIFETIMES = ["week", "month", "never"] as const satisfies readonly Lifetime[];
const ROW =
    "border-app-rule flex min-h-12 items-center justify-between gap-3 border-b py-3 text-app-body leading-6 last:border-b-0";
const NOTE = "text-muted-foreground text-app-caption leading-4";
const LIFETIME_TRIGGER =
    "text-app-body text-app-ink hover:bg-app-hover data-popup-open:bg-app-hover h-8 max-w-full gap-1.5 rounded-app-xs border-0 bg-transparent px-2 py-0 font-normal shadow-none focus-visible:ring-2 focus-visible:ring-ring/40 data-[size=default]:h-8";

export interface ShareOptions {
    amounts: boolean;
    expires: Lifetime | "keep";
}

interface ShareDialogProps {
    /** False when the measure cannot be read as shares of a whole, so publishing requires amounts. */
    hideable: boolean;
    link: SharedLink | undefined;
    name: string;
    now: number;
    onClose: () => void;
    onPublish: (options: ShareOptions) => Promise<void>;
    onRemove: () => void;
    open: boolean;
    preview: (amounts: boolean) => SharedReport | null;
    revoke: {
        body: ReactNode;
        confirming: boolean;
        onCancel: () => void;
        onConfirm: () => void;
    };
    words: ReportWords;
}

function Dot({ color }: { color: string | null }) {
    return (
        <span
            aria-hidden
            className="inline-block size-[9px] shrink-0 rounded-full"
            style={{ background: color ?? "var(--color-app-strong)" }}
        />
    );
}

function metaOf(on: boolean, expiryDate: string | null, sharing: ReportWords["copy"]["sharing"]) {
    if (!on) {
        return sharing.draft.value;
    }
    if (expiryDate === null) {
        return sharing.lifetimes.never.value;
    }
    return `${sharing.expires.value} ${expiryDate}`;
}

interface SharePreviewProps {
    held: boolean;
    hide: boolean;
    lifetime: Lifetime;
    percent: Intl.NumberFormat;
    previewReport: SharedReport | null;
    words: ReportWords;
}

function SharePreview({ held, hide, lifetime, percent, previewReport, words }: SharePreviewProps) {
    const { sharing } = words.copy;
    if (previewReport === null) {
        return (
            <output className="text-muted-foreground text-app-label block py-3">
                {held ? sharing.amountsHeld : sharing.percentagesUnavailable}
            </output>
        );
    }
    const rangeName = words.rangeName(monthsOf(previewReport.columns, previewReport.columns[0]?.key.slice(0, 7) ?? ""));
    let unitNote: string = words.copy.measures[previewReport.measure].value;
    if (previewReport.unit === "percent") {
        unitNote = sharing.shareOfTotal.value;
    }
    return (
        <div className="flex min-w-0 flex-col gap-3">
            <div>
                <b className="text-app-body block wrap-anywhere">{previewReport.name}</b>
                <div className={cn(NOTE, "mt-0.5")}>
                    {rangeName} · {unitNote}
                </div>
            </div>
            <ul className="m-0 list-none p-0">
                {previewReport.rows.map((row, index) => (
                    <li
                        className="border-app-rule flex min-h-10 min-w-0 items-center justify-between gap-3 border-b last:border-b-0"
                        key={`${row.name}-${index}`}
                    >
                        <span className="flex min-w-0 items-center gap-2">
                            <Dot color={row.color} />
                            <span className="min-w-0 truncate">{row.name}</span>
                        </span>
                        <span className="dash-figure text-app-label shrink-0 font-medium whitespace-nowrap">
                            {previewReport.unit === "percent"
                                ? percent.format(row.total)
                                : words.measureValue(previewReport.measure, row.total)}
                        </span>
                    </li>
                ))}
            </ul>
            <p className={NOTE}>
                {hide ? sharing.hidden : sharing.shown} · {sharing.expires} {sharing.lifetimes[lifetime]}
            </p>
        </div>
    );
}

export function ShareDialog({
    hideable,
    link,
    name,
    now,
    onClose,
    onPublish,
    onRemove,
    open,
    preview,
    revoke,
    words,
}: ShareDialogProps) {
    const { sharing } = words.copy;
    const { locale } = useLocale();
    const numberLocale = useNumberLocale();
    const timers = useTimers();
    const revokeButton = useRef<HTMLButtonElement>(null);
    const revokeCancel = useRef<HTMLButtonElement>(null);
    const revokeSent = useRef(false);
    const [stepDir, setStepDir] = useState<"next" | "prev" | undefined>(undefined);
    const [tab, setTab] = useState<"privacy" | "preview">("privacy");
    const [picked, setPicked] = useState<{ amounts?: boolean; lifetime?: Lifetime }>({});
    const [busy, setBusy] = useState(false);
    const [failed, setFailed] = useState(false);
    const [copied, setCopied] = useState(false);
    const amountsId = useId();
    const confirmingRevoke = revoke.confirming;
    useOnChange([confirmingRevoke], () => {
        if (confirmingRevoke) {
            revokeCancel.current?.focus();
        } else {
            revokeButton.current?.focus();
        }
    });
    const askRevoke = () => {
        revokeSent.current = false;
        setStepDir("next");
        onRemove();
    };
    const backFromRevoke = () => {
        setStepDir("prev");
        revokeSent.current = false;
        revoke.onCancel();
    };
    const confirmRevoke = () => {
        if (revokeSent.current) {
            return;
        }
        revokeSent.current = true;
        revoke.onConfirm();
    };
    const on = link !== undefined;
    const { amounts, changed, held } = sharePrivacy(hideable, link?.unit, picked.amounts);
    const hide = !amounts;
    const initialLifetime = link ? lifetimeOf(link, now) : "week";
    const lifetime = picked.lifetime ?? initialLifetime;
    const url = link ? sharedUrl(link.slug, locale) : null;
    const failure = words.copy.sharing.failed;
    const { date } = LANGUAGES[locale];
    const expiresAt = link?.expiresAt ?? null;
    const expiryDate =
        expiresAt === null
            ? null
            : new Intl.DateTimeFormat(date, {
                  day: "numeric",
                  month: "short",
                  timeZone: "UTC",
                  year: "numeric",
              }).format(expiresAt);
    const meta = metaOf(on, expiryDate, sharing);
    const previewReport = preview(amounts);
    const percent = new Intl.NumberFormat(numberLocale, {
        maximumFractionDigits: 1,
        style: "unit",
        unit: "percent",
    });
    let amountNote: string = sharing.percentagesUnavailable.value;
    if (hideable) {
        amountNote = sharing.amountsNote.value;
    }
    if (held) {
        amountNote = sharing.amountsHeld.value;
    }

    const run = (job: () => Promise<void>, undo?: () => void) => {
        setBusy(true);
        setFailed(false);
        return settleJob(job, {
            done: () => setBusy(false),
            failed: () => {
                undo?.();
                setFailed(true);
            },
        });
    };
    const submit = () => {
        if (held || busy) {
            return;
        }
        return run(async () => {
            await onPublish({ amounts, expires: on && lifetime === initialLifetime ? "keep" : lifetime });
            setPicked({ amounts });
        });
    };
    const copy = async () => {
        if (url === null) {
            return;
        }
        await navigator.clipboard.writeText(`https://${url}`);
        setCopied(true);
        timers.after(COPIED_MS, () => setCopied(false));
    };

    const previewBody: ReactNode = (
        <SharePreview
            held={held}
            hide={hide}
            lifetime={lifetime}
            percent={percent}
            previewReport={previewReport}
            words={words}
        />
    );

    let title: ReactNode = on ? sharing.manage : sharing.title({ name });
    if (confirmingRevoke) {
        title = sharing.revokeTitle;
    }
    let footer: ReactNode;
    if (confirmingRevoke) {
        footer = (
            <>
                <Button onClick={backFromRevoke} ref={revokeCancel} type="button" variant="secondary">
                    {words.copy.deleting.cancel}
                </Button>
                <Button onClick={confirmRevoke} type="button" variant="destructive">
                    {sharing.revoke}
                </Button>
            </>
        );
    } else if (on) {
        footer = (
            <>
                <Button
                    className="border-destructive text-destructive hover:bg-app-highlight-spend hover:text-destructive"
                    disabled={busy}
                    onClick={askRevoke}
                    ref={revokeButton}
                    type="button"
                    variant="outline"
                >
                    {sharing.revoke}
                </Button>
                <Button disabled={busy || held} onClick={submit} type="button" variant="default">
                    {sharing.update}
                </Button>
            </>
        );
    } else {
        footer = (
            <>
                <Button onClick={onClose} type="button" variant="outline">
                    {words.copy.saving.cancel}
                </Button>
                <Button disabled={busy || held} onClick={submit} type="button" variant="default">
                    {sharing.publish}
                </Button>
            </>
        );
    }

    return (
        <ReportDialog
            description={
                confirmingRevoke ? (
                    <span className="app-step-in block" data-step={stepDir ?? "next"}>
                        {revoke.body}
                    </span>
                ) : undefined
            }
            footer={footer}
            onClose={confirmingRevoke ? backFromRevoke : onClose}
            open={open}
            role={confirmingRevoke ? "alertdialog" : undefined}
            showCloseButton={!confirmingRevoke}
            title={title}
        >
            {confirmingRevoke ? null : (
                <div className={cn("flex min-w-0 flex-col", stepDir === "prev" && "app-step-in")} data-step={stepDir}>
                    {on ? (
                        <div className="border-app-rule flex flex-wrap items-center justify-between gap-3 border-b pb-3">
                            <div className="min-w-0">
                                <b className="text-app-body block wrap-anywhere">{name}</b>
                                <div className={cn(NOTE, "mt-0.5")}>{meta}</div>
                            </div>
                            <Button
                                disabled={busy || changed || failed}
                                onClick={copy}
                                size="sm"
                                type="button"
                                variant="outline"
                            >
                                <Glyph icon={Copy01Icon} size={16} />
                                <SwapText swapKey={copied}>{copied ? sharing.copied : sharing.copy}</SwapText>
                            </Button>
                        </div>
                    ) : null}
                    <SegmentedTabs
                        ariaLabel={sharing.preview.value}
                        className="mt-4"
                        full
                        onChange={(next) => {
                            if (next === "privacy" || next === "preview") {
                                setTab(next);
                            }
                        }}
                        options={[
                            { label: sharing.privacy, value: "privacy" },
                            { label: sharing.preview, value: "preview" },
                        ]}
                        value={tab}
                    />
                    <div className="mt-2 h-[24rem] min-h-0 overflow-y-auto pe-1">
                        {tab === "privacy" ? (
                            <div className="flex flex-col">
                                <div className={ROW}>
                                    <label className="flex min-w-0 flex-1 flex-col" htmlFor={amountsId}>
                                        <span>{hideable ? sharing.amounts : sharing.includeAmounts}</span>
                                        <span className={NOTE}>{amountNote}</span>
                                    </label>
                                    <Switch
                                        checked={hideable ? hide : amounts}
                                        disabled={busy}
                                        id={amountsId}
                                        onCheckedChange={(next) =>
                                            setPicked((before) => ({ ...before, amounts: hideable ? !next : next }))
                                        }
                                    />
                                </div>
                                <div className={ROW}>
                                    <span>{sharing.expires}</span>
                                    <Select
                                        items={LIFETIMES.map((each) => ({
                                            label: sharing.lifetimes[each].value,
                                            value: each,
                                        }))}
                                        onValueChange={(next) => {
                                            const chosen = LIFETIMES.find((each) => each === next);
                                            if (chosen) {
                                                setPicked((before) => ({ ...before, lifetime: chosen }));
                                            }
                                        }}
                                        value={lifetime}
                                    >
                                        <SelectTrigger
                                            aria-label={sharing.expires.value}
                                            className={LIFETIME_TRIGGER}
                                            disabled={busy || held}
                                        >
                                            <SelectValue placeholder={sharing.lifetimes[lifetime].value}>
                                                {sharing.lifetimes[lifetime]}
                                            </SelectValue>
                                        </SelectTrigger>
                                        <SelectContent align="end">
                                            {LIFETIMES.map((each) => (
                                                <SelectItem key={each} value={each}>
                                                    {sharing.lifetimes[each]}
                                                </SelectItem>
                                            ))}
                                        </SelectContent>
                                    </Select>
                                </div>
                                <p className={cn(NOTE, "mt-3")}>
                                    {hideable && hide ? sharing.privacyNote : sharing.privacyNoteAmounts}
                                </p>
                                <p className={cn(NOTE, "mt-3")}>{on ? sharing.changesNote : sharing.draft}</p>
                            </div>
                        ) : (
                            <div className="pt-2">{previewBody}</div>
                        )}
                    </div>
                    {failed ? (
                        <p className="text-destructive text-app-label mt-3" role="alert">
                            {failure}
                        </p>
                    ) : null}
                </div>
            )}
        </ReportDialog>
    );
}
