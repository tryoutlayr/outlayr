import Copy01Icon from "@hugeicons/core-free-icons/Copy01Icon";
import { useTimers } from "@outlayr/shared/lifecycle";
import { Button } from "panelui-web/button";
import { Dialog } from "panelui-web/dialog";
import { Tabs } from "panelui-web/tabs";
import { useId, useState } from "react";
import { useLocale } from "react-intlayer";

import { Glyph } from "@/components/dashboard/accounts/glyph";
import { DialogContent } from "@/components/ui/dialog-content";
import { Switch } from "@/components/ui/switch";
import { settleJob } from "@/lib/settle";

import { lifetimeOf, sharedUrl } from "./links";
import type { Lifetime, SharedLink } from "./links";
import type { ReportWords } from "./words";

const COPIED_MS = 2000;
const LIFETIMES = ["week", "month", "never"] as const satisfies readonly Lifetime[];
const ROW = "border-border flex flex-wrap items-center justify-between gap-3 border-t py-3 text-app-body leading-6";
const NOTE = "text-muted-foreground text-app-caption leading-4";

export interface ShareOptions {
    amounts: boolean;
    expires: Lifetime | "keep";
}

interface ShareDialogProps {
    /** False when the measure cannot be read as shares of a whole, so amounts always show. */
    hideable: boolean;
    link: SharedLink | undefined;
    name: string;
    now: number;
    onClose: () => void;
    onPublish: (options: ShareOptions) => Promise<void>;
    onRemove: () => void;
    open: boolean;
    words: ReportWords;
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
    words,
}: ShareDialogProps) {
    const { sharing } = words.copy;
    const { locale } = useLocale();
    const timers = useTimers();
    const [picked, setPicked] = useState<{ amounts?: boolean; lifetime?: Lifetime }>({});
    const [busy, setBusy] = useState(false);
    const [failed, setFailed] = useState(false);
    const [copied, setCopied] = useState(false);
    const linkId = useId();
    const amountsId = useId();
    const on = link !== undefined;
    const amounts = picked.amounts ?? (link ? link.unit === "amount" : true);
    // The link holds percentages of a report that no longer has any, so its copy stays until amounts are allowed.
    const held = !(hideable || amounts);
    const lifetime = picked.lifetime ?? (link ? lifetimeOf(link, now) : "month");
    const url = link ? sharedUrl(link.slug, locale) : null;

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
    const toggleLink = (next: boolean) => (next ? run(() => onPublish({ amounts, expires: lifetime })) : onRemove());
    const toggleAmounts = (next: boolean) => {
        setPicked((before) => ({ ...before, amounts: next }));
        if (on) {
            run(
                () => onPublish({ amounts: next, expires: "keep" }),
                () => setPicked(({ lifetime: kept }) => ({ lifetime: kept }))
            );
        }
    };
    const pickLifetime = (next: Lifetime) => {
        setPicked((before) => ({ ...before, lifetime: next }));
        if (on) {
            run(
                () => onPublish({ amounts, expires: next }),
                () => setPicked(({ amounts: kept }) => ({ amounts: kept }))
            );
        }
    };
    const copy = async () => {
        if (url === null) {
            return;
        }
        await navigator.clipboard.writeText(`https://${url}`);
        setCopied(true);
        timers.after(COPIED_MS, () => setCopied(false));
    };

    return (
        <Dialog onOpenChange={(next) => next || onClose()} open={open}>
            <DialogContent className="rounded-app-2xl" size="md" variant="plain">
                <Dialog.Header>
                    <Dialog.Title className="wrap-anywhere">{sharing.title({ name })}</Dialog.Title>
                </Dialog.Header>
                <Dialog.Body className="gap-0 pb-1.5">
                    <div className="mb-3 flex flex-wrap items-center gap-2">
                        <output
                            aria-label={sharing.url.value}
                            className={`dash-figure border-input bg-app-fill rounded-app-sm text-app-label flex min-h-9 min-w-0 flex-1 basis-40 items-center border px-3 py-1 wrap-anywhere ${
                                on ? "" : "text-muted-foreground"
                            }`}
                        >
                            {url ?? sharedUrl("…", locale)}
                        </output>
                        <Button disabled={!on} onClick={copy} size="sm" variant="outline">
                            <Glyph className="text-muted-foreground" icon={Copy01Icon} size={16} />
                            {copied ? sharing.copied : sharing.copy}
                        </Button>
                    </div>
                    <div className={ROW}>
                        <label className="flex min-w-0 flex-1 flex-col" htmlFor={linkId}>
                            <span>{sharing.link}</span>
                            <span className={NOTE}>{sharing.linkNote}</span>
                        </label>
                        <Switch checked={on} disabled={busy} id={linkId} onCheckedChange={toggleLink} />
                    </div>
                    <div className={ROW}>
                        <label className="flex min-w-0 flex-1 flex-col" htmlFor={amountsId}>
                            <span>{sharing.amounts}</span>
                            <span className={NOTE}>{held ? sharing.amountsHeld : sharing.amountsNote}</span>
                        </label>
                        <Switch
                            checked={amounts}
                            disabled={busy || (!hideable && amounts)}
                            id={amountsId}
                            onCheckedChange={toggleAmounts}
                        />
                    </div>
                    <div className={ROW}>
                        <span>{sharing.expires}</span>
                        <Tabs
                            onValueChange={(next: Lifetime) => pickLifetime(next)}
                            value={lifetime}
                            variant="segmented"
                        >
                            <Tabs.List aria-label={sharing.expires.value} className="h-auto max-w-full flex-wrap">
                                {LIFETIMES.map((each) => (
                                    <Tabs.Trigger disabled={busy || held} key={each} value={each}>
                                        {sharing.lifetimes[each]}
                                    </Tabs.Trigger>
                                ))}
                            </Tabs.List>
                        </Tabs>
                    </div>
                    {failed ? (
                        <p className="text-destructive text-app-label pb-2" role="alert">
                            {sharing.failed}
                        </p>
                    ) : null}
                </Dialog.Body>
                <Dialog.Footer>
                    <Button className="flex-1" onClick={onClose}>
                        {sharing.done}
                    </Button>
                </Dialog.Footer>
            </DialogContent>
        </Dialog>
    );
}
