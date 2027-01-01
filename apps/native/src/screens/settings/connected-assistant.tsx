import Tick02Icon from "@hugeicons-pro/core-stroke-rounded/Tick02Icon";
import { HugeiconsIcon } from "@hugeicons/react-native";
import { Stack, useNavigation } from "expo-router";
import { useState } from "react";
import { View } from "react-native";

import { InlineFailure } from "@/components/form/inline-failure";
import { LinkRow } from "@/components/list/list-row";
import { RowShell } from "@/components/list/row-shell";
import { AreaCentered } from "@/components/settings/area-header";
import { AreaPage } from "@/components/settings/area-page";
import { ConnectedLogos } from "@/components/settings/connected-logos";
import { CONNECTION_ROW_LOGO } from "@/components/settings/connection-row";
import { SettingsCard } from "@/components/settings/settings-card";
import type { SettingsIconName } from "@/components/settings/settings-icons";
import { Text } from "@/components/text";
import { ANY_APP, connectionAccess, OTHER_ASSISTANTS, surfaceForClient } from "@/domain/assistants";
import type { ConnectedApp, ConnectionAccess, McpConnection } from "@/domain/assistants";
import { useMcpConnections, useRevokeMcpConnection } from "@/hooks/use-mcp-connections";
import type { McpConnectionsResult, RevokeMcpConnection } from "@/hooks/use-mcp-connections";
import { useProEntitled } from "@/hooks/use-pro-locked";
import type { TranslationKey } from "@/i18n/catalog";
import { useTranslation } from "@/i18n/context";
import { usePageRouter } from "@/navigation/page-router";
import { useColors } from "@/theme/use-colors";

import { ConnectedAppLogo, ConnectedCard, useConnectionName, useDisconnect, useLastUsed } from "./assistant-parts";

const HEADER_LOGO = 56;

type Grant = "needsPro" | "never" | "no" | "yes";

const GRANT_LABEL = {
    needsPro: "settings.assistants.access.needsPro",
    never: "common.never",
    no: "settings.assistants.access.no",
    yes: "settings.assistants.access.yes",
} as const satisfies Record<Grant, TranslationKey>;

function entriesTitle({ edits, logs }: ConnectionAccess): TranslationKey {
    if (edits === logs) {
        return "settings.assistants.access.change";
    }
    return edits ? "settings.assistants.access.edit" : "settings.assistants.access.log";
}

function AccessRow({
    detail,
    grant,
    icon,
    title,
}: {
    detail?: string;
    grant: Grant;
    icon: SettingsIconName;
    title: string;
}) {
    const t = useTranslation();
    const colors = useColors();
    const answer = t(GRANT_LABEL[grant]);
    return (
        <View accessibilityLabel={[title, detail, answer].filter(Boolean).join(", ")} accessible>
            <RowShell detail={detail} icon={icon} title={title}>
                {grant === "yes" ? (
                    <HugeiconsIcon color={colors.income} icon={Tick02Icon} size={20} strokeWidth={2.6} />
                ) : (
                    <Text className="text-caption text-muted">{answer}</Text>
                )}
            </RowShell>
        </View>
    );
}

/** What the user approved, and what their plan lets it do now: the server refuses changes without Pro. */
function AccessCard({ access, entitled }: { access: ConnectionAccess; entitled: boolean }) {
    const t = useTranslation();
    const changes: Grant = entitled ? "yes" : "needsPro";
    const more = access.editsWhatItReads
        ? "settings.assistants.access.editMore"
        : "settings.assistants.access.editSome";
    const budgets = access.changesGoals
        ? "settings.assistants.access.budgetsAndGoals"
        : "settings.assistants.access.budgets";
    const managed = [
        access.changesBudgets ? t(budgets) : null,
        // The one change the server allows on the free plan.
        entitled ? null : t("settings.assistants.access.removeRules"),
    ].filter((part) => part !== null);
    const entriesDetail = () => {
        if (access.edits) {
            return t(more);
        }
        return access.logs ? t("settings.assistants.access.logMore") : undefined;
    };
    return (
        <SettingsCard title={t("settings.assistants.whatItCanDo")}>
            <AccessRow
                detail={access.reads ? t("settings.assistants.access.readMore") : undefined}
                grant={access.reads ? "yes" : "no"}
                icon="View"
                title={t("settings.assistants.access.read")}
            />
            {access.readsGoals ? (
                <AccessRow grant="yes" icon="Target02" title={t("settings.assistants.access.readGoals")} />
            ) : null}
            <AccessRow
                detail={entriesDetail()}
                grant={access.edits || access.logs ? changes : "no"}
                icon="PencilEdit02"
                title={t(entriesTitle(access))}
            />
            {access.changesCategories ? (
                <AccessRow
                    detail={managed.length === 0 ? undefined : managed.join(". ")}
                    grant={changes}
                    icon="DashboardSquare01"
                    title={t("settings.assistants.access.manage")}
                />
            ) : null}
            <AccessRow grant="never" icon="MoneySend01" title={t("settings.assistants.access.moveMoney")} />
        </SettingsCard>
    );
}

/** The other apps of the same assistant. "Others" is a list of strangers, so it has none. */
function AlsoOn({ app, onOpen }: { app: ConnectedApp; onOpen: (surface: string) => void }) {
    const t = useTranslation();
    const { assistant } = app;
    if (assistant === null || assistant.id === OTHER_ASSISTANTS) {
        return null;
    }
    const connected = new Set(app.connections.map(({ name }) => surfaceForClient(assistant, name)));
    const rest = assistant.surfaces.filter((surface) => !connected.has(surface));
    return rest.length === 0 ? null : (
        <SettingsCard title={t("settings.assistants.alsoOn")}>
            {rest.map((surface) => (
                <LinkRow
                    detail={surface.kind === "cli" ? t("settings.assistants.inTerminal") : undefined}
                    key={surface.label}
                    leading={<ConnectedAppLogo assistant={assistant} size={CONNECTION_ROW_LOGO} />}
                    onPress={() => onOpen(surface.label)}
                    title={surface.label}
                />
            ))}
        </SettingsCard>
    );
}

function DisconnectCard({
    connection,
    footer,
    label,
    revoke,
}: {
    connection: McpConnection;
    footer: string;
    label: string;
    revoke: RevokeMcpConnection;
}) {
    const t = useTranslation();
    const router = usePageRouter();
    const navigation = useNavigation();
    const { busy, confirm } = useDisconnect({
        connectionId: connection.id,
        name: useConnectionName()(connection, label),
        onDone: () => {
            // The answer can take a while, and by then the user may have left this page.
            if (navigation.isFocused()) {
                router.back();
            }
        },
        revoke,
    });
    return (
        <View style={busy ? { opacity: 0.4 } : undefined}>
            <SettingsCard footer={footer}>
                <LinkRow
                    destructive
                    icon="Unlink01"
                    noChevron
                    onPress={busy ? undefined : confirm}
                    title={t("settings.assistants.disconnect")}
                />
            </SettingsCard>
        </View>
    );
}

function Connected({
    app,
    entitled,
    onOpen,
    revoke,
}: {
    app: ConnectedApp;
    entitled: boolean;
    onOpen: (surface: string) => void;
    revoke: RevokeMcpConnection;
}) {
    return (
        <>
            <AccessCard access={connectionAccess(app.connections)} entitled={entitled} />
            {app.connections.length > 1 ? (
                <ConnectedCard
                    items={app.connections.map((connection) => ({ connection, label: app.label, othersStay: true }))}
                    revoke={revoke}
                />
            ) : null}
            <AlsoOn app={app} onOpen={onOpen} />
        </>
    );
}

function appWith(result: McpConnectionsResult, ids: readonly string[]): ConnectedApp | undefined {
    return result.kind === "ready"
        ? result.apps.find(({ connections }) => connections.some(({ id }) => ids.includes(id)))
        : undefined;
}

export interface ConnectedAssistantPageProps {
    /** Any connection of the app to show. */
    connectionId: string;
    /** The server knows this account has Pro. */
    entitled: boolean;
    result: McpConnectionsResult;
    revoke: RevokeMcpConnection;
}

export function ConnectedAssistantPage({ connectionId, entitled, result, revoke }: ConnectedAssistantPageProps) {
    const t = useTranslation();
    const router = usePageRouter();
    const lastUsed = useLastUsed();
    // As it was first seen: it names the page once the app is gone, and finds it if only one connection is.
    const [opened, setOpened] = useState<ConnectedApp>();
    const app = appWith(result, opened?.connections.map(({ id }) => id) ?? [connectionId]);
    if (opened === undefined && app !== undefined) {
        setOpened(app);
    }
    const shown = app ?? opened;
    const assistant = shown?.assistant ?? null;
    const single = app?.connections.length === 1 ? app.connections[0] : undefined;
    const footer = t("settings.assistants.footer");
    const title = shown === undefined ? t("settings.assistants.title") : shown.label || t("settings.hub.unnamedApp");
    const caption = () => {
        if (app !== undefined) {
            return `${t("settings.hub.connected")}. ${lastUsed(app.lastUsedAt)}`;
        }
        return result.kind === "ready" ? t("settings.assistants.gone") : undefined;
    };
    const open = (surface: string) =>
        router.push({
            params: { id: assistant?.id ?? OTHER_ASSISTANTS, surface },
            pathname: "/settings/integrations/assistant/[id]",
        });
    const setUp = () => {
        const known = assistant === null ? undefined : surfaceForClient(assistant, shown?.connections[0]?.name);
        open(known?.label ?? ANY_APP);
    };
    return (
        <>
            {/* Not `Stack.Screen.Title`, which drops the title style the area sets. */}
            <Stack.Screen options={{ title }} />
            <AreaPage
                area="automation"
                header={
                    <AreaCentered caption={caption()}>
                        <ConnectedLogos
                            logos={[{ id: "app", logo: <ConnectedAppLogo assistant={assistant} size={HEADER_LOGO} /> }]}
                        />
                    </AreaCentered>
                }
                title={title}
            >
                <InlineFailure message={result.kind === "error" ? t("settings.assistants.loadFailed") : null} />
                {app === undefined ? null : <Connected app={app} entitled={entitled} onOpen={open} revoke={revoke} />}
                {result.kind === "loading" ? null : (
                    <SettingsCard footer={single === undefined ? footer : undefined}>
                        <LinkRow icon="Link01" onPress={setUp} title={t("settings.assistants.setupSteps")} />
                    </SettingsCard>
                )}
                {single === undefined ? null : (
                    <DisconnectCard connection={single} footer={footer} label={title} revoke={revoke} />
                )}
            </AreaPage>
        </>
    );
}

export function ConnectedAssistant({ connectionId }: { connectionId: string }) {
    return (
        <ConnectedAssistantPage
            connectionId={connectionId}
            // Not `useProLocked`: right after a purchase the server still refuses changes.
            entitled={useProEntitled()}
            result={useMcpConnections()}
            revoke={useRevokeMcpConnection()}
        />
    );
}
