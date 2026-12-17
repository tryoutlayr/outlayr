import ArrowRight01Icon from "@hugeicons/core-free-icons/ArrowRight01Icon";
import BotIcon from "@hugeicons/core-free-icons/BotIcon";
import Copy01Icon from "@hugeicons/core-free-icons/Copy01Icon";
import MoreHorizontalIcon from "@hugeicons/core-free-icons/MoreHorizontalIcon";
import WebhookIcon from "@hugeicons/core-free-icons/WebhookIcon";
import { HugeiconsIcon } from "@hugeicons/react";
import { api } from "@outlayr/backend/convex/_generated/api";
import { LEDGER_MCP_ORIGIN } from "@outlayr/shared/urls";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useId, useState } from "react";
import type { ReactNode } from "react";
import { useIntlayer, useLocale } from "react-intlayer";
import { toast } from "sonner";

import { Empty } from "@/components/dashboard/home/empty";
import { Button } from "@/components/ui/button";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Field, FieldLabel } from "@/components/ui/field";
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from "@/components/ui/input-group";
import { LoadError, StaleLine, useKeptFailure } from "@/components/ui/load-error";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { connectionsQuery } from "@/lib/account-state";
import { convexClient } from "@/lib/convex";

import { Banks } from "./banks";
import { SettingsConfirmDialog, SettingsDialogFrame } from "./dialog-footer";
import { SectionHead, SettingsSection, Tray } from "./parts";

const SERVER = `${LEDGER_MCP_ORIGIN}/mcp`;

interface Agent {
    createdAt: number;
    id: string;
    lastUsedAt?: number;
    name?: string;
    scopes: readonly string[];
}

function useCopyServer() {
    const copy = useIntlayer("dashboard-connections");
    return async () => {
        try {
            await navigator.clipboard.writeText(SERVER);
            toast.success(copy.copied.value);
        } catch {
            toast.error(copy.copyFailed.value);
        }
    };
}

function ConnectDialog({ onClose, open }: { onClose: () => void; open: boolean }) {
    const copy = useIntlayer("dashboard-connections");
    const serverId = useId();
    const write = useCopyServer();
    return (
        <SettingsDialogFrame
            description={copy.connectBody}
            footer={
                <Button variant="default" onClick={onClose} type="button">
                    {copy.done}
                </Button>
            }
            onOpenChange={(next) => next || onClose()}
            open={open}
            title={copy.connect}
        >
            <Field className="min-w-0 gap-1.5">
                <FieldLabel htmlFor={serverId}>{copy.server}</FieldLabel>
                <InputGroup variant="spaced">
                    <InputGroupInput
                        id={serverId}
                        className="font-app-mono text-app-label"
                        onFocus={(event) => event.currentTarget.select()}
                        readOnly
                        value={SERVER}
                    />
                    <InputGroupAddon align="inline-end">
                        <InputGroupButton
                            className="text-app-muted hover:bg-app-hover hover:text-app-ink focus-visible:ring-app-tint/25 me-1 size-7 shrink-0 p-0 focus-visible:ring-2"
                            size="icon-xs"
                            aria-label={copy.copyServer.value}
                            onClick={write}
                        >
                            <HugeiconsIcon icon={Copy01Icon} size={15} />
                        </InputGroupButton>
                    </InputGroupAddon>
                </InputGroup>
            </Field>
            <Button onClick={write} variant="outline">
                <HugeiconsIcon icon={Copy01Icon} size={15} />
                {copy.copyServer}
            </Button>
        </SettingsDialogFrame>
    );
}

function DisconnectDialog({
    agent,
    onClose,
    onConfirm,
    open,
}: {
    agent: Agent | null;
    onClose: () => void;
    onConfirm: (agent: Agent) => Promise<void>;
    open: boolean;
}) {
    const copy = useIntlayer("dashboard-connections");
    return (
        <SettingsConfirmDialog
            action={copy.disconnect}
            body={copy.disconnectBody}
            cancel={copy.cancel}
            onAction={() => {
                if (agent) {
                    return onConfirm(agent);
                }
                return undefined;
            }}
            onOpenChange={(next) => next || onClose()}
            open={open}
            title={copy.disconnectTitle({ name: agent?.name ?? copy.agent.value })}
            tone="destructive"
        />
    );
}

function useAccessLabel() {
    const copy = useIntlayer("dashboard-connections");
    const labels = useIntlayer("connect").scopes;
    return (scopes: readonly string[]) => {
        const reads = scopes.includes("ledger:read");
        const logs = scopes.includes("ledger:write");
        const access = [];
        if (reads && logs) {
            access.push(copy.readLog);
        } else if (reads) {
            access.push(copy.read);
        } else if (logs) {
            access.push(copy.logOnly);
        }
        if (scopes.includes("ledger:goals:read")) {
            access.push(labels["ledger:goals:read"].title);
        }
        if (scopes.includes("ledger:manage")) {
            access.push(labels["ledger:manage"].title);
        }
        if (scopes.includes("ledger:edit")) {
            access.push(labels["ledger:edit"].title);
        }
        if (access.length === 0) {
            access.push(copy.read);
        }
        return access.map((label) => (
            <span className="block" key={label.value}>
                {label}
            </span>
        ));
    };
}

function PlaceholderRow() {
    return (
        <TableRow className="hover:bg-transparent">
            <TableCell className="ps-0">
                <span className="flex items-center gap-2.5">
                    <Skeleton className="rounded-app-sm size-8 shrink-0" />
                    <Skeleton className="h-4 w-28" />
                </span>
            </TableCell>
            <TableCell className="max-sm:hidden">
                <Skeleton className="h-4 w-16" />
            </TableCell>
            <TableCell className="max-sm:hidden">
                <Skeleton className="h-4 w-14" />
            </TableCell>
            <TableCell className="max-sm:hidden">
                <Skeleton className="h-4 w-14" />
            </TableCell>
            <TableCell className="w-10 pe-0" />
        </TableRow>
    );
}

function AgentsTable({
    agents,
    busyId,
    day,
    onDisconnect,
}: {
    agents: readonly Agent[];
    busyId: string | null;
    day: (at: number) => string;
    onDisconnect: (agent: Agent) => void;
}) {
    const copy = useIntlayer("dashboard-connections");
    const access = useAccessLabel();
    return (
        <Table aria-label={copy.agents.value} data-rows-enter>
            <TableHeader>
                <TableRow className="hover:bg-transparent">
                    <TableHead className="ps-0">{copy.agent}</TableHead>
                    <TableHead className="max-sm:hidden">{copy.access}</TableHead>
                    <TableHead className="max-sm:hidden">{copy.connected}</TableHead>
                    <TableHead className="max-sm:hidden">{copy.lastUsed}</TableHead>
                    <TableHead className="w-10 pe-0" />
                </TableRow>
            </TableHeader>
            <TableBody>
                {agents.map((agent) => {
                    const name = agent.name ?? copy.agent.value;
                    const busy = busyId === agent.id;
                    let lastUsed: ReactNode = copy.neverUsed;
                    if (agent.lastUsedAt !== undefined) {
                        lastUsed = day(agent.lastUsedAt);
                    }
                    if (busy) {
                        lastUsed = copy.disconnecting;
                    }
                    return (
                        <TableRow className="h-12 max-sm:h-auto" key={agent.id}>
                            <TableCell className="ps-0 align-middle">
                                <span className="flex min-w-0 items-center gap-2.5">
                                    <span className="bg-app-fill text-app-muted rounded-app-sm grid size-8 shrink-0 place-items-center">
                                        <HugeiconsIcon icon={BotIcon} size={16} />
                                    </span>
                                    <span className="min-w-0">
                                        <span className="ph-no-capture block font-medium wrap-anywhere">{name}</span>
                                        <span className="text-app-muted text-app-caption block sm:hidden">
                                            {access(agent.scopes)}
                                        </span>
                                    </span>
                                </span>
                            </TableCell>
                            <TableCell className="text-app-muted max-sm:hidden">{access(agent.scopes)}</TableCell>
                            <TableCell className="text-app-muted max-sm:hidden">{day(agent.createdAt)}</TableCell>
                            <TableCell className="text-app-muted max-sm:hidden">{lastUsed}</TableCell>
                            <TableCell align="end" className="w-10 pe-0">
                                <DropdownMenu>
                                    <DropdownMenuTrigger
                                        render={
                                            <Button
                                                aria-label={copy.more({ name }).value}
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
                                    <DropdownMenuContent align="end" className="w-60" sideOffset={4}>
                                        <DropdownMenuItem
                                            disabled={busy}
                                            onClick={() => onDisconnect(agent)}
                                            variant="destructive"
                                        >
                                            {copy.disconnect}
                                        </DropdownMenuItem>
                                    </DropdownMenuContent>
                                </DropdownMenu>
                            </TableCell>
                        </TableRow>
                    );
                })}
            </TableBody>
        </Table>
    );
}

export function Connections() {
    const copy = useIntlayer("dashboard-connections");
    const settingsCopy = useIntlayer("dashboard-settings");
    const webhooks = useIntlayer("dashboard-webhooks");
    const { locale } = useLocale();
    const [connecting, setConnecting] = useState(false);
    const [target, setTarget] = useState<Agent | null>(null);
    const [disconnecting, setDisconnecting] = useState(false);
    const [busyId, setBusyId] = useState<string | null>(null);
    const [gone, setGone] = useState<ReadonlySet<string>>(new Set());
    const [thisYear] = useState(() => new Date().getFullYear());
    const query = useQuery(connectionsQuery);
    const { data } = query;
    const firstLoad = useKeptFailure(query.error, query.isPending);
    const failedFirstLoad = firstLoad.error !== null && data === undefined;
    const loading = data === undefined && !failedFirstLoad;
    const failure = firstLoad.error ?? new Error("The agents did not load");
    const agents: readonly Agent[] = (data ?? []).filter(({ id }) => !gone.has(id));

    const day = (at: number) =>
        new Date(at).toLocaleDateString(locale, {
            day: "numeric",
            month: "short",
            year: new Date(at).getFullYear() === thisYear ? undefined : "numeric",
        });

    const disconnect = async (agent: Agent) => {
        setBusyId(agent.id);
        try {
            await convexClient().mutation(api.mcp.revokeConnection, { id: agent.id });
            setGone((current) => new Set(current).add(agent.id));
            toast.success(copy.disconnected({ name: agent.name ?? copy.agent.value }).value);
        } catch {
            toast.error(copy.disconnectFailed.value);
            setBusyId(null);
            throw new Error("disconnect failed");
        }
        setBusyId(null);
    };

    const connectButton = (
        <Button variant="default" className="max-sm:h-11" onClick={() => setConnecting(true)} size="sm">
            {copy.connect}
        </Button>
    );

    const headerAction = <span data-setting-field="connections.connect">{connectButton}</span>;

    let agentsBody: ReactNode = null;
    if (loading) {
        agentsBody = (
            <Table aria-label={copy.agents.value}>
                <TableBody>
                    <PlaceholderRow />
                    <PlaceholderRow />
                </TableBody>
            </Table>
        );
    } else if (agents.length === 0) {
        agentsBody = <Empty body={copy.emptyBody} kind="dock" title={copy.emptyTitle} />;
    } else {
        agentsBody = (
            <AgentsTable
                agents={agents}
                busyId={busyId}
                day={day}
                onDisconnect={(agent) => {
                    setTarget(agent);
                    setDisconnecting(true);
                }}
            />
        );
    }

    return (
        <>
            <Tray>
                <SectionHead action={headerAction} title={settingsCopy.sections.connections} />
                <SettingsSection
                    action={
                        loading ? null : (
                            <span className="font-app-mono tabular-nums">
                                {copy.agentsCount({ count: agents.length })}
                            </span>
                        )
                    }
                    field="connections.agents"
                    title={copy.agents}
                >
                    {failedFirstLoad ? (
                        <LoadError
                            error={failure}
                            kind="dock"
                            onRetry={() => query.refetch()}
                            retrying={firstLoad.retrying}
                            title={copy.loadFailed}
                            works={copy.works}
                        />
                    ) : (
                        <>
                            {query.isError ? (
                                <StaleLine
                                    at={query.dataUpdatedAt}
                                    error={failure}
                                    onRetry={() => query.refetch()}
                                    retrying={query.isFetching}
                                    works={copy.works}
                                />
                            ) : null}
                            {agentsBody}
                        </>
                    )}
                </SettingsSection>
                <Banks />
                <SettingsSection field="connections.webhooks" title={webhooks.webhooks}>
                    <Link
                        className="hover:bg-app-hover focus-visible:ring-app-tint/25 rounded-app-sm -mx-2 flex min-h-11 min-w-0 items-center gap-3 px-2 py-3 text-left outline-none focus-visible:ring-2"
                        to="/settings/connections/webhooks"
                    >
                        <span className="bg-app-fill text-app-muted rounded-app-sm grid size-7 shrink-0 place-items-center">
                            <HugeiconsIcon icon={WebhookIcon} size={15} />
                        </span>
                        <span className="min-w-0 flex-1">
                            <span className="text-app-body block font-medium">{webhooks.rowTitle}</span>
                            <span className="text-app-muted text-app-label block leading-[1.45]">
                                {webhooks.rowHint}
                            </span>
                        </span>
                        <HugeiconsIcon className="text-app-muted size-4.5 shrink-0" icon={ArrowRight01Icon} />
                    </Link>
                </SettingsSection>
            </Tray>
            <ConnectDialog onClose={() => setConnecting(false)} open={connecting} />
            <DisconnectDialog
                agent={target}
                onClose={() => setDisconnecting(false)}
                onConfirm={disconnect}
                open={disconnecting}
            />
        </>
    );
}
