import type { KnownFeature } from "@outlayr/backend/confect/featureFinder";
import { api } from "@outlayr/backend/convex/_generated/api";
import { useNavigate } from "@tanstack/react-router";
import { useId, useRef, useState } from "react";
import type { FormEvent, ReactNode } from "react";
import { useIntlayer, useLocale } from "react-intlayer";

import { useDirtyGuard } from "@/components/dashboard/settings/draft-guard";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogClose, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { FormError } from "@/components/ui/form-error";
import { Input } from "@/components/ui/input";
import { SwapText } from "@/components/ui/swap-text";
import { Switch } from "@/components/ui/switch";
import { convexClient } from "@/lib/convex";
import { settleJob } from "@/lib/settle";

import packageJson from "../../../../../../native/package.json";
import { SettingsDialogContent } from "../dialog-content";
import { SettingsDialogFooter } from "../dialog-footer";

const MAX_TEXT = 1000;

interface Sent {
    reason: string;
    wish: string;
}

// The web app has no debt interest field, so that match falls back to the plain thanks.
type WebFeature = Exclude<KnownFeature, "debtInterest">;

const FEATURE_PATHS = {
    debtDueDate: "/debts",
    entryAccount: "/transactions",
    entryDate: "/transactions",
    entryTime: "/transactions",
    installments: "/installments",
} as const satisfies Record<WebFeature, string>;

const onWeb = (feature: KnownFeature | null): feature is WebFeature => feature !== null && feature in FEATURE_PATHS;

export function browserName(userAgent: string) {
    if (userAgent.includes("Firefox/")) {
        return "Firefox";
    }
    if (userAgent.includes("Edg/")) {
        return "Edge";
    }
    if (userAgent.includes("Chrome/")) {
        return "Chrome";
    }
    return userAgent.includes("Safari/") ? "Safari" : "Browser";
}

function NotifyControl({
    disabled = false,
    notify,
    onChange,
}: {
    disabled?: boolean;
    notify: boolean;
    onChange: (next: boolean) => void;
}) {
    const copy = useIntlayer("dashboard-about");
    return (
        <label className="text-app-body flex items-center justify-between gap-3 font-medium">
            {copy.notify}
            <Switch checked={notify} disabled={disabled} onCheckedChange={onChange} />
        </label>
    );
}

function SuggestForm({ answerKnown, onClose }: { answerKnown: boolean; onClose: () => void }) {
    const copy = useIntlayer("dashboard-about");
    const { locale } = useLocale();
    const navigate = useNavigate();
    const formId = useId();
    const wishInput = useRef<HTMLInputElement>(null);
    const [submissionId] = useState(() => crypto.randomUUID());
    const [wish, setWish] = useState("");
    const [reason, setReason] = useState("");
    const [wishError, setWishError] = useState<ReactNode>(null);
    const [notify, setNotify] = useState(true);
    const [busy, setBusy] = useState(false);
    const [failure, setFailure] = useState<string | null>(null);
    const [sent, setSent] = useState<Sent | null>(null);
    const [match, setMatch] = useState<{ entry: Sent; feature: WebFeature } | null>(null);
    useDirtyGuard({
        dirty: sent === null && match === null && (wish !== "" || reason !== ""),
        name: copy.suggest.value,
    });
    const featureCopy = {
        debtDueDate: { detail: copy.debtDueDateDetail, title: copy.debtDueDateTitle },
        entryAccount: { detail: copy.entryAccountDetail, title: copy.entryAccountTitle },
        entryDate: { detail: copy.entryDateDetail, title: copy.entryDateTitle },
        entryTime: { detail: copy.entryTimeDetail, title: copy.entryTimeTitle },
        installments: { detail: copy.installmentsDetail, title: copy.installmentsTitle },
    } satisfies Record<WebFeature, { detail: string; title: string }>;
    const submit = (event: FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        if (busy) {
            return;
        }
        const wishText = wish.trim();
        if (wishText === "") {
            setWishError(copy.wishRequired);
            wishInput.current?.focus();
            return;
        }
        const entry = { reason: reason.trim(), wish: wishText };
        setWishError(null);
        setBusy(true);
        setFailure(null);
        return settleJob(
            async () => {
                const result = await convexClient().action(api.featureRequests.send, {
                    appVersion: packageJson.version,
                    locale,
                    notify,
                    osName: "Web",
                    osVersion: browserName(navigator.userAgent),
                    reason: entry.reason,
                    submissionId,
                    wish: entry.wish,
                });
                if (result.status !== "ok") {
                    setFailure(result.status === "rateLimited" ? copy.rateLimited.value : copy.failed.value);
                    return;
                }
                if (answerKnown && onWeb(result.feature)) {
                    setMatch({ entry, feature: result.feature });
                    return;
                }
                setSent(entry);
            },
            { done: () => setBusy(false), failed: () => setFailure(copy.failed.value) }
        );
    };
    if (match !== null) {
        const { entry, feature } = match;
        const dismissMatch = () => {
            setSent(entry);
            setMatch(null);
            void convexClient()
                .action(api.featureRequests.rejectMatch, { feature, submissionId })
                .catch(() => undefined);
        };
        const showMatch = () => {
            onClose();
            void navigate({ to: FEATURE_PATHS[feature] });
        };
        return (
            <>
                <DialogHeader>
                    <DialogTitle>{copy.knownTitle}</DialogTitle>
                </DialogHeader>
                <DialogBody>
                    <div className="flex flex-col gap-1">
                        <p className="text-app-body font-medium">{featureCopy[feature].title}</p>
                        <p className="text-app-muted text-app-body">{featureCopy[feature].detail}</p>
                    </div>
                    <NotifyControl disabled notify={notify} onChange={setNotify} />
                    <p className="text-app-muted text-app-label">{copy.knownFootnote}</p>
                </DialogBody>
                <SettingsDialogFooter className="max-sm:flex-wrap">
                    <Button onClick={dismissMatch} variant="ghost">
                        {copy.knownNo}
                    </Button>
                    <Button variant="default" onClick={showMatch}>
                        {copy.knownYes}
                    </Button>
                </SettingsDialogFooter>
            </>
        );
    }
    if (sent !== null) {
        return (
            <>
                <DialogHeader>
                    <DialogTitle>{copy.sent}</DialogTitle>
                </DialogHeader>
                <DialogBody>
                    <p className="text-app-muted text-app-body">
                        {
                            copy.echo({
                                tail: sent.reason ? copy.echoTail({ reason: sent.reason }).value : "",
                                wish: sent.wish,
                            }).value
                        }
                    </p>
                    <NotifyControl disabled notify={notify} onChange={setNotify} />
                </DialogBody>
                <SettingsDialogFooter>
                    <Button variant="default" onClick={onClose}>
                        {copy.done}
                    </Button>
                </SettingsDialogFooter>
            </>
        );
    }
    return (
        <>
            <DialogHeader>
                <DialogTitle>{copy.suggest}</DialogTitle>
            </DialogHeader>
            <DialogBody>
                <form className="flex flex-col gap-4" id={formId} noValidate onSubmit={submit}>
                    <Field className="min-w-0 gap-1.5" data-invalid={Boolean(wishError) || undefined}>
                        <FieldLabel htmlFor={`${formId}-wish`}>{copy.wish}</FieldLabel>
                        <Input
                            aria-describedby={wishError ? `${formId}-wish-error` : undefined}
                            aria-invalid={wishError ? true : undefined}
                            autoFocus
                            id={`${formId}-wish`}
                            maxLength={MAX_TEXT}
                            onChange={(event) => {
                                setWish(event.target.value);
                                setWishError(null);
                            }}
                            ref={wishInput}
                            value={wish}
                        />
                        {wishError ? (
                            <FieldError className="text-app-label" id={`${formId}-wish-error`}>
                                {wishError}
                            </FieldError>
                        ) : null}
                    </Field>
                    <Field className="min-w-0 gap-1.5">
                        <FieldLabel htmlFor={`${formId}-reason`}>{copy.reason}</FieldLabel>
                        <Input
                            id={`${formId}-reason`}
                            maxLength={MAX_TEXT}
                            onChange={(event) => setReason(event.target.value)}
                            value={reason}
                        />
                    </Field>
                    <NotifyControl notify={notify} onChange={setNotify} />
                    <p className="text-app-muted text-app-label">{copy.privacy}</p>
                    {failure ? <FormError>{failure}</FormError> : null}
                </form>
            </DialogBody>
            <SettingsDialogFooter className="max-sm:flex-wrap">
                <DialogClose render={<Button className="h-app-control!" disabled={busy} variant="ghost" />}>
                    {copy.cancel}
                </DialogClose>
                <Button variant="default" aria-busy={busy} disabled={busy} form={formId} type="submit">
                    <SwapText swapKey={busy}>{busy ? copy.sending : copy.send}</SwapText>
                </Button>
            </SettingsDialogFooter>
        </>
    );
}

function SuggestDialog({
    answerKnown = true,
    onClose,
    open,
}: {
    answerKnown?: boolean;
    onClose: () => void;
    open: boolean;
}) {
    return (
        <Dialog onOpenChange={(next) => next || onClose()} open={open}>
            <SettingsDialogContent>
                <SuggestForm answerKnown={answerKnown} onClose={onClose} />
            </SettingsDialogContent>
        </Dialog>
    );
}

export function SuggestButton() {
    const copy = useIntlayer("dashboard-about");
    const [open, setOpen] = useState(false);
    return (
        <>
            <Button data-setting-control="" onClick={() => setOpen(true)} size="sm" variant="outline">
                {copy.suggest}
            </Button>
            <SuggestDialog onClose={() => setOpen(false)} open={open} />
        </>
    );
}

export { SuggestDialog };
