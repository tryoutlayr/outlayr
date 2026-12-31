import PlusSignIcon from "@hugeicons-pro/core-stroke-rounded/PlusSignIcon";
import { HugeiconsIcon } from "@hugeicons/react-native";
import { endpointState } from "@outlayr/shared/webhooks";
import type { EndpointState } from "@outlayr/shared/webhooks";
import { useRouter } from "expo-router";
import { useState } from "react";
import type { ReactNode } from "react";
import { Alert, Clipboard, Pressable, View } from "react-native";

import { InlineFailure } from "@/components/form/inline-failure";
import { LinkRow } from "@/components/list/list-row";
import { AreaCentered } from "@/components/settings/area-header";
import { AreaPage } from "@/components/settings/area-page";
import { ConnectedLogos } from "@/components/settings/connected-logos";
import { ConnectionLogo } from "@/components/settings/connection-logo";
import { CONNECTION_ROW_LOGO } from "@/components/settings/connection-row";
import { SettingsAction } from "@/components/settings/settings-action";
import { SettingsCard } from "@/components/settings/settings-card";
import { Text } from "@/components/text";
import { useDatabase } from "@/contexts/local-data-context";
import { useSyncStatus } from "@/data/use-sync-status";
import { useOpenPaywall } from "@/hooks/use-pro-gate";
import { useProEntitled } from "@/hooks/use-pro-locked";
import { useWebhookStatus } from "@/hooks/use-webhook-status";
import { useTranslation } from "@/i18n/context";
import type { TranslateFn } from "@/i18n/context";
import { useAuthSession } from "@/lib/auth-session";
import { CONVEX_SITE_URL } from "@/lib/cloud-configuration";
import { useOnChange, useOnMount, useTimers } from "@/lib/lifecycle";
import { notifyFailure } from "@/lib/notify";
import { endpointAddress, inboundEndpoint, newInboundToken, webhookAgo } from "@/lib/webhook-settings";
import type { WebhookAgo, WebhookEndpoint, WebhookStatusView } from "@/lib/webhook-settings";
import { useAtomAction } from "@/state/use-atom-action";
import { revokeInboundTokenCommand, setInboundTokenCommand } from "@/state/webhook-commands";
import { useColors } from "@/theme/use-colors";

import { WebhookAction } from "./webhook-action";
import { webhookMint } from "./webhook-mint";

const TOKEN_HINT = "••••";
const TICK_MS = 60_000;

const HEADER_LOGOS = (["zapier", "ifttt", "tasker"] as const).map((id) => ({
    id,
    logo: <ConnectionLogo id={id} size={44} />,
}));

const STATE_TONE = { failing: "danger", off: "muted" } as const satisfies Record<
    Exclude<EndpointState, "active">,
    string
>;

function agoText(t: TranslateFn, at: number, now: number): string {
    const ago: WebhookAgo = webhookAgo(at, now);
    return "count" in ago ? t(ago.key, { count: ago.count }) : t(ago.key);
}

export function Webhooks() {
    const db = useDatabase();
    const { accountId } = useAuthSession();
    const entitled = useProEntitled();
    const syncOn = useSyncStatus(db).enabled;
    useOnMount(webhookMint.enterPage);

    // One page for every state, so its header does not mount again when the status arrives.
    return (
        <WebhooksPage>
            {accountId === null ? <PlanPrompts /> : <SignedInWebhooks ready={entitled && syncOn} />}
        </WebhooksPage>
    );
}

function SignedInWebhooks({ ready }: { ready: boolean }) {
    const t = useTranslation();
    const status = useWebhookStatus();

    if (status.kind !== "ready" && !ready) {
        return <PlanPrompts />;
    }

    if (status.kind === "loading") {
        return null;
    }

    if (status.kind === "error") {
        return <InlineFailure message={t("settings.webhooks.failed")} />;
    }

    const configured = status.status.inbound !== null || status.status.endpoints.length > 0;
    if (!(ready || configured)) {
        return <PlanPrompts />;
    }

    return <WebhookSections canManage={ready} status={status.status} />;
}

export function WebhooksPage({ children }: { children: ReactNode }) {
    const t = useTranslation();
    return (
        <AreaPage
            area="automation"
            header={
                <AreaCentered caption={t("settings.webhooks.caption")}>
                    <ConnectedLogos logos={HEADER_LOGOS} />
                </AreaCentered>
            }
            title={t("nav.settings.webhooks")}
        >
            {children}
        </AreaPage>
    );
}

export function PlanPrompts() {
    const t = useTranslation();
    const router = useRouter();
    const openPaywall = useOpenPaywall();
    const db = useDatabase();
    const { accountId } = useAuthSession();
    const entitled = useProEntitled();
    const syncOn = useSyncStatus(db).enabled;
    const syncReady = accountId !== null && syncOn;

    return (
        <>
            <SettingsCard>
                <LinkRow detail={t("settings.webhooks.free.body")} title={t("pro.entry.title")} />
                {syncReady ? null : (
                    <LinkRow
                        icon="Cloud"
                        onPress={() => router.push("/settings/sync")}
                        title={t("settings.sync.navTitle")}
                        value={t("settings.sync.off")}
                    />
                )}
            </SettingsCard>
            {entitled ? null : (
                <View className="pb-4">
                    <SettingsAction
                        busy={false}
                        busyLabel=""
                        disabled={false}
                        label={t("settings.banks.gate.free.action")}
                        onPress={() => openPaywall("webhooks")}
                    />
                </View>
            )}
        </>
    );
}

export function WebhookSections({ canManage, status }: { canManage: boolean; status: WebhookStatusView }) {
    const router = useRouter();
    const [now, setNow] = useState(Date.now);
    const timers = useTimers();

    useOnChange([status], () => {
        setNow(Date.now());
    });

    useOnMount(() => {
        const tick = () => {
            setNow(Date.now());
            timers.after(TICK_MS, tick);
        };
        return timers.after(TICK_MS, tick);
    });

    // A sheet opened now would be under the one that shows the secret on its way.
    const open = (href: Parameters<typeof router.push>[0]) => {
        if (!webhookMint.isBusy()) {
            router.push(href);
        }
    };

    return (
        <>
            {canManage ? null : <PlanPrompts />}
            {status.inbound !== null || canManage ? (
                <Receive canManage={canManage} inbound={status.inbound} now={now} />
            ) : null}
            {status.endpoints.length > 0 || canManage ? (
                <Send
                    canManage={canManage}
                    endpoints={status.endpoints}
                    now={now}
                    onAdd={() => open("/settings/integrations/webhooks/add")}
                    onOpen={(id) => open({ params: { id }, pathname: "/settings/integrations/webhooks/address" })}
                />
            ) : null}
        </>
    );
}

function Receive({
    canManage,
    inbound,
    now,
}: {
    canManage: boolean;
    inbound: WebhookStatusView["inbound"];
    now: number;
}) {
    const t = useTranslation();
    const router = useRouter();
    const [copied, setCopied] = useState(false);
    const address = inboundEndpoint(CONVEX_SITE_URL);

    const fail = () => notifyFailure({ title: t("settings.webhooks.failed") });
    const failMint = () => {
        webhookMint.end();
        fail();
    };
    const saveToken = useAtomAction(setInboundTokenCommand, {
        onFailure: failMint,
        onSuccess: ({ saved, token }) => {
            if (!saved) {
                failMint();
            } else if (webhookMint.handOver({ kind: "token", value: token })) {
                router.push("/settings/integrations/webhooks/secret");
            }
        },
    });
    const revokeToken = useAtomAction(revokeInboundTokenCommand, { onFailure: fail });

    const createToken = () => {
        if (webhookMint.begin()) {
            saveToken({ token: newInboundToken() });
        }
    };

    const confirmRevoke = () =>
        Alert.alert(t("settings.webhooks.revokeTitle"), t("settings.webhooks.revokeBody"), [
            { style: "cancel", text: t("common.cancel") },
            {
                onPress: () => revokeToken(undefined),
                style: "destructive",
                text: t("settings.webhooks.revokeAction"),
            },
        ]);

    return (
        <SettingsCard footer={t("settings.webhooks.receiveFooter")} title={t("settings.webhooks.receive")}>
            {inbound === null ? (
                <WebhookAction
                    icon={{ name: "Key01", tint: "orange" }}
                    label={t("settings.webhooks.createToken")}
                    onPress={createToken}
                />
            ) : (
                <>
                    {address === null ? null : (
                        <LinkRow
                            accessibilityLabel={`${t("settings.webhooks.copyUrl")}, ${address.display}`}
                            detail={address.display}
                            noChevron
                            onPress={() => {
                                Clipboard.setString(address.full);
                                setCopied(true);
                            }}
                            title={t("settings.webhooks.url")}
                            value={t(copied ? "common.copied" : "common.copy")}
                        />
                    )}
                    <LinkRow title={t("settings.webhooks.token")} value={`${TOKEN_HINT}${inbound.hint}`} />
                    <LinkRow
                        title={t("settings.webhooks.lastUsed")}
                        value={
                            inbound.lastUsedAt === undefined ? t("common.never") : agoText(t, inbound.lastUsedAt, now)
                        }
                    />
                    {canManage ? <WebhookAction label={t("settings.webhooks.rotate")} onPress={createToken} /> : null}
                    <WebhookAction destructive label={t("settings.webhooks.revoke")} onPress={confirmRevoke} />
                </>
            )}
        </SettingsCard>
    );
}

function Send({
    canManage,
    endpoints,
    now,
    onAdd,
    onOpen,
}: {
    canManage: boolean;
    endpoints: readonly WebhookEndpoint[];
    now: number;
    onAdd: () => void;
    onOpen: (id: string) => void;
}) {
    const t = useTranslation();
    const colors = useColors();

    return (
        <SettingsCard
            accessory={
                canManage ? (
                    <Pressable
                        accessibilityRole="button"
                        className="flex-row items-center gap-1 active:opacity-60"
                        hitSlop={12}
                        onPress={onAdd}
                    >
                        <HugeiconsIcon color={colors.tint} icon={PlusSignIcon} size={15} strokeWidth={2.4} />
                        <Text className="text-tint text-subtitle font-sans-semibold">{t("settings.webhooks.add")}</Text>
                    </Pressable>
                ) : undefined
            }
            footer={t("settings.webhooks.sendFooter")}
            title={t("settings.webhooks.send")}
        >
            {endpoints.length === 0 ? (
                <LinkRow icon="Plus" onPress={onAdd} title={t("settings.webhooks.addAddress")} />
            ) : (
                endpoints.map((endpoint) => (
                    <EndpointRow
                        endpoint={endpoint}
                        key={endpoint._id}
                        now={now}
                        onPress={() => onOpen(endpoint._id)}
                    />
                ))
            )}
        </SettingsCard>
    );
}

function deliveryText(t: TranslateFn, state: EndpointState, { lastDelivery }: WebhookEndpoint, now: number) {
    if (state === "off") {
        return t("settings.webhooks.state.offDetail");
    }
    if (lastDelivery === undefined) {
        return t("settings.webhooks.state.nothing");
    }
    const when = agoText(t, lastDelivery.at, now);
    return state === "failing"
        ? t("settings.webhooks.state.lastTryFailed", { when })
        : t("settings.webhooks.state.delivered", { when });
}

function EndpointRow({ endpoint, now, onPress }: { endpoint: WebhookEndpoint; now: number; onPress: () => void }) {
    const t = useTranslation();
    const state = endpointState(endpoint);

    return (
        <LinkRow
            detail={deliveryText(t, state, endpoint, now)}
            leading={<ConnectionLogo id="webhooks" size={CONNECTION_ROW_LOGO} />}
            onPress={onPress}
            title={endpointAddress(endpoint.url)}
            value={state === "active" ? undefined : t(`settings.webhooks.state.${state}`)}
            valueTone={state === "active" ? undefined : STATE_TONE[state]}
        />
    );
}
