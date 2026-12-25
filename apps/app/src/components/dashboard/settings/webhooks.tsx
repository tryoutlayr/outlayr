import Copy01Icon from "@hugeicons/core-free-icons/Copy01Icon";
import MoreHorizontalIcon from "@hugeicons/core-free-icons/MoreHorizontalIcon";
import PlusIcon from "@hugeicons/core-free-icons/PlusSignIcon";
import { HugeiconsIcon } from "@hugeicons/react";
import { MAX_ENDPOINTS, MAX_FAILURES, TEST_COOLDOWN_MS } from "@outlayr/backend/confect/webhooks.spec";
import { api } from "@outlayr/backend/convex/_generated/api";
import { endpointState } from "@outlayr/shared/webhooks";
import type { EndpointState } from "@outlayr/shared/webhooks";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useId, useRef, useState } from "react";
import type { ReactNode } from "react";
import { useIntlayer } from "react-intlayer";
import { toast } from "sonner";

import { useDateFormat } from "@/components/dashboard/home/format";
import { Button } from "@/components/ui/button";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { LoadError, StaleLine, useKeptFailure } from "@/components/ui/load-error";
import { RecoveryStatus, useCooldown, useRecovery } from "@/components/ui/recovery";
import { Skeleton } from "@/components/ui/skeleton";
import { SwapText } from "@/components/ui/swap-text";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { limitsQuery, webhooksQuery } from "@/lib/account-state";
import { convexClient, convexUrls } from "@/lib/convex";
import { settleJob } from "@/lib/settle";
import { endpointAddress, inboundEndpoint, newInboundToken, newSigningSecret } from "@/lib/webhooks";
import type { WebhookEndpoint, WebhookStatusView } from "@/lib/webhooks";

import { SettingsConfirmDialog, SettingsDialogFrame } from "./dialog-footer";
import { useDirtyGuard } from "./draft-guard";
import { SectionHead, SettingsSection, SettingRow, Tray } from "./parts";
import { SETTING_FIELD_IDS } from "./registry";

const useWebhookDay = () => {
    const date = useDateFormat();
    return (at: number) => date.full(new Date(at).toISOString().slice(0, 10));
};

interface ShownSecret {
    kind: "signing" | "token";
    value: string;
}

function validEndpointUrl(raw: string) {
    if (!URL.canParse(raw)) {
        return false;
    }
    const url = new URL(raw);
    const host = url.hostname.toLowerCase();
    if (url.protocol !== "https:" || url.username !== "" || url.password !== "") {
        return false;
    }
    if (host === "localhost" || !host.includes(".")) {
        return false;
    }
    return ![".localhost", ".local", ".internal", ".lan", ".home.arpa"].some((suffix) => host.endsWith(suffix));
}

export function Webhooks() {
    const copy = useIntlayer("dashboard-webhooks");
    const limits = useQuery(limitsQuery);
    const status = useQuery(webhooksQuery);
    const title = copy.webhooks;
    const retry = () => {
        void limits.refetch();
        void status.refetch();
    };
    const limitsFailure = useKeptFailure(limits.error, limits.isPending);
    const statusFailure = useKeptFailure(status.error, status.isPending);
    let failure: ReturnType<typeof useKeptFailure> | null = null;
    if (limits.data === undefined && limitsFailure.error) {
        failure = limitsFailure;
    } else if (status.data === undefined && statusFailure.error) {
        failure = statusFailure;
    }
    if (failure?.error) {
        return (
            <Tray>
                <SectionHead backTo="/settings/connections" title={title} />
                <SettingsSection field="connections.webhooks.receive" title={copy.receive}>
                    <LoadError
                        error={failure.error}
                        kind="dock"
                        onRetry={retry}
                        retrying={failure.retrying}
                        title={copy.loadFailed}
                    />
                </SettingsSection>
            </Tray>
        );
    }
    if (limits.data === undefined || status.data === undefined) {
        return <Pending title={title} />;
    }
    const canManage = limits.data?.pro === true;
    const view = status.data;
    const configured = view.inbound !== null || view.endpoints.length > 0;
    // Reassurance needs cached proof: a first-load failure or an empty list proves nothing.
    const works = view.endpoints.some((endpoint) => endpointState(endpoint) === "active") ? copy.works : undefined;
    const stale =
        limits.isError || status.isError
            ? {
                  at: status.dataUpdatedAt,
                  error: limits.error ?? status.error ?? new Error("The webhooks did not refresh"),
                  retrying: limits.isFetching || status.isFetching,
                  retry,
                  works,
              }
            : undefined;
    if (!(canManage || configured)) {
        return <FreePlan stale={stale} title={title} />;
    }
    return <WebhookSections canManage={canManage} stale={stale} status={view} title={title} />;
}

function Pending({ title }: { title: ReactNode }) {
    const copy = useIntlayer("dashboard-webhooks");
    return (
        <Tray>
            <SectionHead backTo="/settings/connections" title={title} />
            <SettingsSection field="connections.webhooks.receive" title={copy.receive}>
                <div className="flex flex-col gap-3 py-4">
                    <Skeleton className="h-5 w-40" />
                    <Skeleton className="h-5 w-56" />
                </div>
            </SettingsSection>
            <SettingsSection title={copy.send}>
                <div className="flex flex-col gap-3 py-4">
                    <Skeleton className="h-5 w-full" />
                    <Skeleton className="h-5 w-3/4" />
                </div>
            </SettingsSection>
        </Tray>
    );
}

function FreePlanCard() {
    const copy = useIntlayer("dashboard-webhooks");
    return (
        <SettingsSection title={copy.free.title}>
            <div className="flex flex-wrap items-center justify-between gap-3 py-3">
                <p className="text-app-body text-app-muted min-w-0 flex-1 leading-[1.45]">{copy.free.body}</p>
                <Button
                    className="max-sm:h-11"
                    nativeButton={false}
                    render={<Link to="/settings/plan" />}
                    size="sm"
                    variant="outline"
                >
                    {copy.free.upgrade}
                </Button>
            </div>
        </SettingsSection>
    );
}

function FreePlan({
    stale,
    title,
}: {
    stale?: {
        at: number;
        error: Error;
        retry: () => void;
        retrying: boolean;
        works?: ReactNode;
    };
    title: ReactNode;
}) {
    return (
        <Tray>
            <SectionHead backTo="/settings/connections" title={title} />
            {stale ? (
                <StaleLine
                    at={stale.at}
                    error={stale.error}
                    onRetry={stale.retry}
                    retrying={stale.retrying}
                    works={stale.works}
                />
            ) : null}
            <FreePlanCard />
        </Tray>
    );
}

type EndpointJob = "test" | "rotate" | "remove";

function TestButton({
    endpoint,
    job,
    markBusy,
}: {
    endpoint: WebhookEndpoint;
    job: EndpointJob | undefined;
    markBusy: (id: string, job: EndpointJob | null) => void;
}) {
    const copy = useIntlayer("dashboard-webhooks");
    const recovery = useRecovery();
    const busy = job !== undefined;
    const [localTestedAt, setLocalTestedAt] = useState<number | undefined>(undefined);
    const testedAt = Math.max(endpoint.testedAt ?? 0, localTestedAt ?? 0) || undefined;
    const cooldown = useCooldown(testedAt, TEST_COOLDOWN_MS);
    const blocked = recovery.blocked || cooldown.active;
    const test = () => {
        if (busy || recovery.limited || cooldown.active) {
            return;
        }
        recovery.clear();
        markBusy(endpoint._id, "test");
        return settleJob(
            async () => {
                const sent = await convexClient().mutation(api.webhooks.testEndpoint, {
                    endpointId: endpoint._id,
                    recoveryErrors: true,
                });
                if (sent) {
                    setLocalTestedAt(Date.now());
                    toast.success(copy.testSent.value);
                } else {
                    toast(copy.testSoon.value);
                }
            },
            {
                done: () => markBusy(endpoint._id, null),
                failed: (error) => {
                    if (!recovery.fail(error)) {
                        toast.error(copy.failed.value);
                    }
                },
            }
        );
    };
    let status = recovery.failure;
    if (status === null && cooldown.active) {
        status = { deadline: null, kind: "rateLimited", retryAfter: cooldown.retryAfter };
    }
    return (
        <>
            <RecoveryStatus failure={status} onRetry={busy || cooldown.active ? undefined : test} />
            <Button className="max-sm:h-11" disabled={busy || blocked} onClick={test} size="sm" variant="outline">
                {job === "test" ? copy.testing : copy.test}
            </Button>
        </>
    );
}

function StateCell({ state }: { state: EndpointState }) {
    const copy = useIntlayer("dashboard-webhooks");
    if (state === "active") {
        return (
            <span className="flex items-center gap-2">
                <span className="bg-app-muted size-1.5 rounded-full" />
                <span className="text-app-ink">{copy.state.active}</span>
            </span>
        );
    }
    if (state === "failing") {
        return <span className="text-app-warn">{copy.state.failing}</span>;
    }
    return (
        <span className="block min-w-0">
            <span className="text-app-muted block" title={copy.state.offDetail.value}>
                {copy.state.disabled}
            </span>
            <span className="text-app-muted text-app-caption block leading-[1.4]">{copy.state.offDetail}</span>
        </span>
    );
}

function DeliveryCell({ endpoint }: { endpoint: WebhookEndpoint }) {
    const copy = useIntlayer("dashboard-webhooks");
    const day = useWebhookDay();
    const { lastDelivery } = endpoint;
    if (lastDelivery === undefined) {
        return <span className="text-app-muted">{copy.state.nothing}</span>;
    }
    const when = day(lastDelivery.at);
    const ok = lastDelivery.status >= 200 && lastDelivery.status < 300;
    return (
        <span className={ok ? undefined : "text-app-warn"}>
            {ok ? copy.state.delivered({ when }) : copy.state.lastTryFailed({ when })}
        </span>
    );
}

function useCopy() {
    const copy = useIntlayer("dashboard-webhooks");
    return async (value: string) => {
        try {
            await navigator.clipboard.writeText(value);
            toast.success(copy.copied.value);
        } catch {
            toast.error(copy.copyFailed.value);
        }
    };
}

function SecretContent({ kind, secret }: { kind: "signing" | "token"; secret: string }) {
    const copy = useIntlayer("dashboard-webhooks");
    const copyText = useCopy();
    const write = () => copyText(secret);
    return (
        <>
            <div className="flex min-w-0 items-center gap-3">
                <span className="text-app-body font-app-mono min-w-0 flex-1 break-all select-all">{secret}</span>
                <Button onClick={write} size="sm" type="button" variant="outline">
                    <HugeiconsIcon icon={Copy01Icon} size={15} />
                    {copy.secret.copy}
                </Button>
            </div>
            <p className="text-app-muted text-app-label leading-[1.45]">{copy.secret.once}</p>
            <span className="sr-only">{kind === "signing" ? copy.secret.signing : copy.secret.token}</span>
        </>
    );
}

function SecretDialog({ onClose, secret }: { onClose: () => void; secret: ShownSecret | null }) {
    const copy = useIntlayer("dashboard-webhooks");
    return (
        <SettingsDialogFrame
            footer={
                <Button onClick={onClose} type="button" variant="ghost">
                    {copy.done}
                </Button>
            }
            onOpenChange={(next) => next || onClose()}
            open={secret !== null}
            title={secret?.kind === "signing" ? copy.secret.signing : copy.secret.token}
        >
            {secret === null ? null : <SecretContent kind={secret.kind} secret={secret.value} />}
        </SettingsDialogFrame>
    );
}

function AddDialog({ onClose, open }: { onClose: () => void; open: boolean }) {
    const copy = useIntlayer("dashboard-webhooks");
    const settingsCopy = useIntlayer("dashboard-settings");
    const [url, setUrl] = useState("");
    const [error, setError] = useState<string | null>(null);
    const [busy, setBusy] = useState(false);
    const [secret, setSecret] = useState<string | null>(null);
    const [discardOpen, setDiscardOpen] = useState(false);
    const minting = useRef(false);
    const formId = useId();
    useDirtyGuard({
        dirty: open && secret === null && url.trim() !== "",
        field: SETTING_FIELD_IDS.webhooksAdd,
        name: copy.addAddress.value,
    });

    const close = () => {
        if (busy) {
            return;
        }
        setUrl("");
        setError(null);
        setSecret(null);
        setDiscardOpen(false);
        onClose();
    };
    const requestClose = () => {
        if (busy) {
            return;
        }
        if (secret === null && url.trim() !== "") {
            setDiscardOpen(true);
            return;
        }
        close();
    };

    const submit = () => {
        const trimmed = url.trim();
        if (trimmed === "") {
            setError(copy.addFailed.value);
            return;
        }
        if (!validEndpointUrl(trimmed)) {
            setError(copy.invalidUrl.value);
            return;
        }
        if (minting.current) {
            return;
        }
        minting.current = true;
        setBusy(true);
        setError(null);
        return settleJob(
            async () => {
                const minted = newSigningSecret();
                const result = await convexClient().mutation(api.webhooks.addEndpoint, {
                    secret: minted,
                    url: trimmed,
                });
                switch (result.kind) {
                    case "added": {
                        setSecret(minted);
                        break;
                    }
                    case "invalidUrl": {
                        setError(copy.invalidUrl.value);
                        break;
                    }
                    case "invalidSecret": {
                        setError(copy.invalidSecret.value);
                        break;
                    }
                    case "tooMany": {
                        setError(copy.tooMany.value);
                        break;
                    }
                    default: {
                        setError(copy.addFailed.value);
                    }
                }
            },
            {
                done: () => {
                    minting.current = false;
                    setBusy(false);
                },
                failed: () => setError(copy.addFailed.value),
            }
        );
    };

    return (
        <>
            <SettingsDialogFrame
                footer={
                    secret === null ? (
                        <>
                            <Button disabled={busy} onClick={requestClose} type="button" variant="ghost">
                                {copy.cancel}
                            </Button>
                            <Button variant="default" disabled={busy || url.trim() === ""} form={formId} type="submit">
                                <SwapText swapKey={busy}>{busy ? copy.addBusy : copy.add}</SwapText>
                            </Button>
                        </>
                    ) : (
                        <Button onClick={close} type="button" variant="ghost">
                            {copy.done}
                        </Button>
                    )
                }
                onOpenChange={(next) => next || requestClose()}
                open={open}
                title={secret === null ? copy.addAddress : copy.secret.signing}
            >
                {secret === null ? (
                    <form
                        className="flex min-w-0 flex-col gap-4"
                        id={formId}
                        noValidate
                        onSubmit={(event) => {
                            event.preventDefault();
                            submit();
                        }}
                    >
                        <div data-setting-field={SETTING_FIELD_IDS.webhooksAdd}>
                            <Field className="min-w-0 gap-1.5" data-invalid={error !== null || undefined}>
                                <FieldLabel htmlFor={`${formId}-url`}>{copy.address}</FieldLabel>
                                <Input
                                    aria-describedby={error === null ? undefined : `${formId}-error`}
                                    aria-invalid={error !== null || undefined}
                                    autoComplete="off"
                                    autoFocus
                                    data-setting-control=""
                                    id={`${formId}-url`}
                                    inputMode="url"
                                    onChange={(event) => {
                                        setUrl(event.target.value);
                                        setError(null);
                                    }}
                                    placeholder={copy.addPlaceholder.value}
                                    spellCheck={false}
                                    value={url}
                                />
                                {error === null ? null : (
                                    <FieldError className="text-app-label" id={`${formId}-error`}>
                                        {error}
                                    </FieldError>
                                )}
                            </Field>
                        </div>
                        <p className="text-app-body text-app-muted leading-[1.45]">{copy.addDisclosure}</p>
                    </form>
                ) : (
                    <SecretContent kind="signing" secret={secret} />
                )}
            </SettingsDialogFrame>
            <SettingsConfirmDialog
                action={settingsCopy.frame.discard}
                body={settingsCopy.frame.discardBodyGeneric}
                cancel={copy.cancel}
                onAction={close}
                onOpenChange={setDiscardOpen}
                open={discardOpen}
                title={settingsCopy.frame.discardTitle}
            />
        </>
    );
}

function WebhookSections({
    canManage,
    stale,
    status,
    title,
}: {
    canManage: boolean;
    stale?: { at: number; error: Error; retry: () => void; retrying: boolean; works?: ReactNode };
    status: WebhookStatusView;
    title: ReactNode;
}) {
    const copy = useIntlayer("dashboard-webhooks");
    const day = useWebhookDay();
    const [tokenBusy, setTokenBusy] = useState(false);
    const [endpointJobs, setEndpointJobs] = useState<ReadonlyMap<string, EndpointJob>>(() => new Map());
    const [shownSecret, setShownSecret] = useState<ShownSecret | null>(null);
    const [adding, setAdding] = useState(false);
    const [revoking, setRevoking] = useState(false);
    const [rotating, setRotating] = useState(false);
    const [removing, setRemoving] = useState<WebhookEndpoint | null>(null);
    const [resigning, setResigning] = useState<string | null>(null);
    const minting = useRef(false);
    const inbound = inboundEndpoint(convexUrls().convexSiteUrl);
    const resignTarget = canManage ? status.endpoints.find((endpoint) => endpoint._id === resigning) : undefined;
    // An address removed elsewhere or a lapsed plan drops the question, so it can't reopen later.
    if (resigning !== null && resignTarget === undefined) {
        setResigning(null);
    }
    if (removing !== null && !status.endpoints.some((endpoint) => endpoint._id === removing._id)) {
        setRemoving(null);
    }

    const fail = () => toast.error(copy.failed.value);

    const copyText = useCopy();

    const createToken = () => {
        if (minting.current) {
            return;
        }
        minting.current = true;
        setTokenBusy(true);
        return settleJob(
            async () => {
                const token = newInboundToken();
                const saved = await convexClient().mutation(api.webhooks.setInboundToken, { token });
                if (!saved) {
                    fail();
                    return;
                }
                setShownSecret({ kind: "token", value: token });
            },
            {
                done: () => {
                    minting.current = false;
                    setTokenBusy(false);
                },
                failed: fail,
            }
        );
    };

    const revokeToken = () => {
        setRevoking(false);
        setTokenBusy(true);
        return settleJob(
            async () => {
                await convexClient().mutation(api.webhooks.revokeInboundToken, {});
            },
            { done: () => setTokenBusy(false), failed: fail }
        );
    };

    const markBusy = (id: string, job: EndpointJob | null) =>
        setEndpointJobs((jobs) => {
            const next = new Map(jobs);
            if (job === null) {
                next.delete(id);
            } else {
                next.set(id, job);
            }
            return next;
        });

    const rotateSecret = (endpoint: WebhookEndpoint) => {
        if (minting.current) {
            return;
        }
        minting.current = true;
        markBusy(endpoint._id, "rotate");
        return settleJob(
            async () => {
                const secret = newSigningSecret();
                const saved = await convexClient().mutation(api.webhooks.setEndpointSecret, {
                    endpointId: endpoint._id,
                    secret,
                });
                if (!saved) {
                    fail();
                    return;
                }
                setShownSecret({ kind: "signing", value: secret });
            },
            {
                done: () => {
                    minting.current = false;
                    markBusy(endpoint._id, null);
                },
                failed: fail,
            }
        );
    };

    const removeEndpoint = (endpoint: WebhookEndpoint) => {
        setRemoving(null);
        markBusy(endpoint._id, "remove");
        return settleJob(
            async () => {
                await convexClient().mutation(api.webhooks.removeEndpoint, { endpointId: endpoint._id });
            },
            { done: () => markBusy(endpoint._id, null), failed: fail }
        );
    };

    const headerAction = canManage ? (
        <span data-setting-field={SETTING_FIELD_IDS.webhooksAdd}>
            <Button variant="default" className="max-sm:h-11" onClick={() => setAdding(true)} size="sm">
                <HugeiconsIcon icon={PlusIcon} size={16} />
                {copy.addAddress}
            </Button>
        </span>
    ) : null;

    return (
        <>
            <Tray>
                <SectionHead action={headerAction} backTo="/settings/connections" title={title} />
                {stale ? (
                    <StaleLine
                        at={stale.at}
                        error={stale.error}
                        onRetry={stale.retry}
                        retrying={stale.retrying}
                        works={stale.works}
                    />
                ) : null}
                {canManage ? null : <FreePlanCard />}
                {status.inbound !== null || canManage ? (
                    <SettingsSection field="connections.webhooks.receive" title={copy.receive}>
                        {status.inbound === null ? (
                            <SettingRow field="connections.webhooks.token" label={copy.token} hint={copy.noToken}>
                                <Button disabled={tokenBusy} onClick={() => createToken()} size="sm" variant="outline">
                                    {tokenBusy ? copy.minting : copy.createToken}
                                </Button>
                            </SettingRow>
                        ) : (
                            <>
                                <SettingRow
                                    field="connections.webhooks.token"
                                    hint={
                                        <span className="block">
                                            <span className="font-app-mono">{`••••${status.inbound.hint}`}</span>
                                            {" · "}
                                            {copy.lastUsed}{" "}
                                            {status.inbound.lastUsedAt === undefined
                                                ? copy.never
                                                : day(status.inbound.lastUsedAt)}
                                        </span>
                                    }
                                    label={copy.token}
                                >
                                    {canManage ? (
                                        <Button
                                            className="max-sm:h-11"
                                            disabled={tokenBusy}
                                            onClick={() => setRotating(true)}
                                            size="sm"
                                            variant="outline"
                                        >
                                            {tokenBusy ? copy.minting : copy.rotate}
                                        </Button>
                                    ) : null}
                                    <DropdownMenu>
                                        <DropdownMenuTrigger
                                            render={
                                                <Button
                                                    aria-label={copy.more.value}
                                                    className="text-app-muted max-sm:size-11"
                                                    disabled={tokenBusy}
                                                    size="icon-sm"
                                                    type="button"
                                                    variant="ghost"
                                                />
                                            }
                                        >
                                            <HugeiconsIcon icon={MoreHorizontalIcon} size={17} />
                                        </DropdownMenuTrigger>
                                        <DropdownMenuContent align="end" className="w-60" sideOffset={4}>
                                            <DropdownMenuItem
                                                disabled={tokenBusy}
                                                onClick={() => setRevoking(true)}
                                                variant="destructive"
                                            >
                                                {copy.revoke}
                                            </DropdownMenuItem>
                                        </DropdownMenuContent>
                                    </DropdownMenu>
                                </SettingRow>
                                <SettingRow
                                    hint={
                                        <span className="block">
                                            {inbound ? (
                                                <span className="font-app-mono block break-all select-all">
                                                    {inbound.display}
                                                </span>
                                            ) : null}
                                            <span className="block">{copy.receiveFooter}</span>
                                        </span>
                                    }
                                    label={copy.address}
                                >
                                    {inbound ? (
                                        <Button
                                            className="max-sm:h-11"
                                            onClick={() => copyText(inbound.full)}
                                            size="sm"
                                            variant="outline"
                                        >
                                            <HugeiconsIcon icon={Copy01Icon} size={15} />
                                            {copy.copyAddress}
                                        </Button>
                                    ) : null}
                                </SettingRow>
                            </>
                        )}
                    </SettingsSection>
                ) : null}
                {status.endpoints.length > 0 || canManage ? (
                    <SettingsSection
                        action={
                            <span className="font-app-mono tabular-nums">
                                {copy.countOf({ count: status.endpoints.length, max: MAX_ENDPOINTS })}
                            </span>
                        }
                        field="connections.webhooks.send"
                        title={copy.send}
                    >
                        {status.endpoints.length === 0 ? (
                            <div className="border-app-rule flex flex-wrap items-center justify-between gap-3 border-b py-4 last:border-b-0">
                                <span className="text-app-body text-app-muted">{copy.noEndpoints}</span>
                            </div>
                        ) : (
                            <Table aria-label={copy.send.value} data-rows-enter>
                                <TableHeader>
                                    <TableRow className="hover:bg-transparent">
                                        <TableHead className="ps-0">{copy.address}</TableHead>
                                        <TableHead>{copy.status}</TableHead>
                                        <TableHead>{copy.lastDelivery}</TableHead>
                                        <TableHead align="end">{copy.failures}</TableHead>
                                        <TableHead className="w-10 pe-0" />
                                    </TableRow>
                                </TableHeader>
                                <TableBody>
                                    {status.endpoints.map((endpoint) => {
                                        const busy = endpointJobs.has(endpoint._id);
                                        return (
                                            <TableRow
                                                className="align-top max-sm:grid max-sm:grid-cols-[minmax(0,1fr)_auto] max-sm:gap-x-3 max-sm:gap-y-1 max-sm:py-3"
                                                key={endpoint._id}
                                            >
                                                <TableCell className="ps-0 max-sm:col-span-2">
                                                    <span
                                                        className="text-app-label block break-all @3xl:max-w-72"
                                                        title={endpoint.url}
                                                    >
                                                        {endpointAddress(endpoint.url)}
                                                    </span>
                                                </TableCell>
                                                <TableCell className="max-sm:col-span-2">
                                                    <StateCell state={endpointState(endpoint)} />
                                                </TableCell>
                                                <TableCell className="max-sm:col-span-2">
                                                    <span className="text-app-muted text-app-caption mb-0.5 block @3xl:sr-only">
                                                        {copy.lastDelivery}
                                                    </span>
                                                    <DeliveryCell endpoint={endpoint} />
                                                </TableCell>
                                                <TableCell align="end" className="max-sm:col-span-2 max-sm:text-start">
                                                    <span className="text-app-muted text-app-caption mb-0.5 block @3xl:sr-only">
                                                        {copy.failures}
                                                    </span>
                                                    <span
                                                        className={`font-app-mono tabular-nums ${endpoint.failures > 0 ? "text-app-warn" : "text-app-muted"}`}
                                                    >
                                                        {copy.countOf({
                                                            count: endpoint.failures,
                                                            max: MAX_FAILURES,
                                                        })}
                                                    </span>
                                                </TableCell>
                                                <TableCell
                                                    align="end"
                                                    className="pe-0 max-sm:col-start-2 max-sm:row-start-1"
                                                >
                                                    <span className="flex flex-wrap justify-end gap-1">
                                                        {canManage ? (
                                                            <TestButton
                                                                endpoint={endpoint}
                                                                job={endpointJobs.get(endpoint._id)}
                                                                markBusy={markBusy}
                                                            />
                                                        ) : null}
                                                        <DropdownMenu>
                                                            <DropdownMenuTrigger
                                                                render={
                                                                    <Button
                                                                        aria-label={copy.more.value}
                                                                        className="text-app-muted max-sm:size-11"
                                                                        disabled={busy}
                                                                        size="icon-sm"
                                                                        type="button"
                                                                        variant="ghost"
                                                                    />
                                                                }
                                                            >
                                                                <HugeiconsIcon icon={MoreHorizontalIcon} size={17} />
                                                            </DropdownMenuTrigger>
                                                            <DropdownMenuContent
                                                                align="end"
                                                                className="w-60"
                                                                sideOffset={4}
                                                            >
                                                                {canManage ? (
                                                                    <DropdownMenuItem
                                                                        disabled={busy}
                                                                        onClick={() => setResigning(endpoint._id)}
                                                                    >
                                                                        {copy.newSecret}
                                                                    </DropdownMenuItem>
                                                                ) : null}
                                                                {canManage ? <DropdownMenuSeparator /> : null}
                                                                <DropdownMenuItem
                                                                    disabled={busy}
                                                                    onClick={() => setRemoving(endpoint)}
                                                                    variant="destructive"
                                                                >
                                                                    {copy.remove}
                                                                </DropdownMenuItem>
                                                            </DropdownMenuContent>
                                                        </DropdownMenu>
                                                    </span>
                                                </TableCell>
                                            </TableRow>
                                        );
                                    })}
                                </TableBody>
                            </Table>
                        )}
                    </SettingsSection>
                ) : null}
            </Tray>
            <AddDialog onClose={() => setAdding(false)} open={adding} />
            <SecretDialog onClose={() => setShownSecret(null)} secret={shownSecret} />
            <SettingsConfirmDialog
                action={copy.rotateAction}
                body={copy.rotateBody}
                cancel={copy.cancel}
                onAction={() => {
                    void createToken();
                }}
                onOpenChange={setRotating}
                open={rotating}
                title={copy.rotateTitle}
            />
            <SettingsConfirmDialog
                action={copy.rotateAction}
                body={copy.newSecretBody}
                cancel={copy.cancel}
                onAction={() => {
                    if (resignTarget !== undefined && !endpointJobs.has(resignTarget._id)) {
                        void rotateSecret(resignTarget);
                    }
                }}
                onOpenChange={(next) => {
                    if (!next) {
                        setResigning(null);
                    }
                }}
                open={resignTarget !== undefined}
                title={copy.newSecretTitle}
            />
            <SettingsConfirmDialog
                action={copy.revokeAction}
                body={copy.revokeBody}
                cancel={copy.cancel}
                onAction={() => {
                    void revokeToken();
                }}
                onOpenChange={(next) => next || setRevoking(false)}
                open={revoking}
                title={copy.revokeTitle}
                tone="destructive"
            />
            <SettingsConfirmDialog
                action={copy.remove}
                body={copy.removeBody}
                cancel={copy.cancel}
                onAction={() => {
                    if (removing && !endpointJobs.has(removing._id)) {
                        void removeEndpoint(removing);
                    }
                }}
                onOpenChange={(next) => next || setRemoving(null)}
                open={removing !== null}
                title={copy.removeTitle}
                tone="destructive"
            />
        </>
    );
}
