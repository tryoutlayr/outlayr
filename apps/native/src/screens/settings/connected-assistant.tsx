import Tick02Icon from "@hugeicons-pro/core-stroke-rounded/Tick02Icon";
import { HugeiconsIcon } from "@hugeicons/react-native";
import { useNavigation, useRouter } from "expo-router";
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
import { ANY_APP, ASSISTANTS, connectionAccess, OTHER_ASSISTANTS, surfaceForClient } from "@/domain/assistants";
import type { ConnectedApp, ConnectionAccess, McpConnection } from "@/domain/assistants";
import { useMcpConnections, useRevokeMcpConnection } from "@/hooks/use-mcp-connections";
import type { McpConnectionsResult, RevokeMcpConnection } from "@/hooks/use-mcp-connections";
import { useProLocked } from "@/hooks/use-pro-locked";
import type { TranslationKey } from "@/i18n/catalog";
import { useTranslation } from "@/i18n/context";
import { useColors } from "@/theme/use-colors";

import { ConnectedAppLogo, ConnectedRow, useConnectionName, useDisconnect, useLastUsed } from "./assistant-parts";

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

/** What the user approved, and what their plan lets it do now: the server refuses changes on the free plan. */
function AccessCard({ access, locked }: { access: ConnectionAccess; locked: boolean }) {
    const t = useTranslation();
    const change = (granted: boolean): Grant => {
        if (!granted) {
            return "no";
        }
        return locked ? "needsPro" : "yes";
    };
    return (
        <SettingsCard title={t("settings.assistants.whatItCanDo")}>
            <AccessRow
                detail={access.readsGoals ? t("settings.assistants.access.readGoals") : undefined}
                grant={access.reads ? "yes" : "no"}
                icon="View"
                title={t("settings.assistants.access.read")}
            />
            <AccessRow
                detail={access.edits ? t("settings.assistants.access.editMore") : undefined}
                grant={change(access.edits || access.logs)}
                icon="PencilEdit02"
                title={t(entriesTitle(access))}
            />
            <AccessRow
                grant={change(access.manages)}
                icon="DashboardSquare01"
                title={t("settings.assistants.access.manage")}
            />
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
    label,
    revoke,
}: {
    connection: McpConnection;
    label: string;
    revoke: RevokeMcpConnection;
}) {
    const t = useTranslation();
    const router = useRouter();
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
            <SettingsCard>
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
    locked,
    onOpen,
    revoke,
}: {
    app: ConnectedApp;
    locked: boolean;
    onOpen: (surface: string) => void;
    revoke: RevokeMcpConnection;
}) {
    const t = useTranslation();
    return (
        <>
            <AccessCard access={connectionAccess(app.connections)} locked={locked} />
            {app.connections.length > 1 ? (
                <SettingsCard title={t("settings.assistants.connectedSection")}>
                    {app.connections.map((connection) => (
                        <ConnectedRow connection={connection} key={connection.id} label={app.label} revoke={revoke} />
                    ))}
                </SettingsCard>
            ) : null}
            <AlsoOn app={app} onOpen={onOpen} />
        </>
    );
}

export interface ConnectedAssistantPageProps {
    /** `ConnectedApp.key`. */
    appKey: string;
    /** On the free plan, where an assistant can read but not change. */
    locked: boolean;
    /** Titles the page once the app is no longer connected. */
    name: string;
    result: McpConnectionsResult;
    revoke: RevokeMcpConnection;
}

export function ConnectedAssistantPage({ appKey, locked, name, result, revoke }: ConnectedAssistantPageProps) {
    const t = useTranslation();
    const router = useRouter();
    const lastUsed = useLastUsed();
    const app = result.kind === "ready" ? result.apps.find(({ key }) => key === appKey) : undefined;
    const assistant = app?.assistant ?? ASSISTANTS.find(({ id }) => appKey === `assistant:${id}`) ?? null;
    const id = assistant?.id ?? OTHER_ASSISTANTS;
    const open = (surface: string) =>
        router.push({ params: { id, surface }, pathname: "/settings/integrations/assistant/[id]" });
    const [first, ...more] = app?.connections ?? [];
    const setUp = () => {
        const known = assistant === null ? undefined : surfaceForClient(assistant, first?.name);
        open(known?.label ?? ANY_APP);
    };
    return (
        <AreaPage
            area="automation"
            footer={t("settings.assistants.footer")}
            header={
                <AreaCentered
                    caption={
                        app === undefined ? undefined : `${t("settings.hub.connected")}. ${lastUsed(app.lastUsedAt)}`
                    }
                >
                    <ConnectedLogos
                        logos={[{ id: appKey, logo: <ConnectedAppLogo assistant={assistant} size={HEADER_LOGO} /> }]}
                    />
                </AreaCentered>
            }
            title={app?.label || name || t("settings.hub.unnamedApp")}
        >
            <InlineFailure message={result.kind === "error" ? t("settings.assistants.loadFailed") : null} />
            {app === undefined ? null : <Connected app={app} locked={locked} onOpen={open} revoke={revoke} />}
            {result.kind === "loading" ? null : (
                <SettingsCard>
                    <LinkRow icon="Link01" onPress={setUp} title={t("settings.assistants.setupSteps")} />
                </SettingsCard>
            )}
            {first !== undefined && more.length === 0 ? (
                <DisconnectCard connection={first} label={app?.label ?? name} revoke={revoke} />
            ) : null}
        </AreaPage>
    );
}

export function ConnectedAssistant({ appKey, name }: { appKey: string; name: string }) {
    return (
        <ConnectedAssistantPage
            appKey={appKey}
            locked={useProLocked()}
            name={name}
            result={useMcpConnections()}
            revoke={useRevokeMcpConnection()}
        />
    );
}
