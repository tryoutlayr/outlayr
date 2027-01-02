import SparklesIcon from "@hugeicons-pro/core-solid-rounded/SparklesIcon";
import { HugeiconsIcon } from "@hugeicons/react-native";
import { useState } from "react";
import { Alert, Pressable } from "react-native";

import { AssistantMark } from "@/components/assistant-mark";
import { RowShell } from "@/components/list/row-shell";
import { IconTile } from "@/components/settings/icon-tile";
import { LogoTile } from "@/components/settings/logo-tile";
import { SettingsCard } from "@/components/settings/settings-card";
import { Text } from "@/components/text";
import { useDisplaySettings } from "@/contexts/display-settings-context";
import { useNow } from "@/data/use-now";
import type { Assistant, McpConnection } from "@/domain/assistants";
import { useAccessibilityTextSize } from "@/hooks/use-accessibility-text-size";
import type { RevokeMcpConnection } from "@/hooks/use-mcp-connections";
import { useLanguage, useTranslation } from "@/i18n/context";
import { useAreaColors } from "@/theme/use-area-colors";

import { dayInWords, momentInWords } from "./connections";

const GLYPH = 0.55;
const BUSY_OPACITY = 0.4;

/** An app that connected itself: its assistant's logo, or a plug when the list does not know it. */
export function ConnectedAppLogo({ assistant, size }: { assistant: Assistant | null | undefined; size: number }) {
    const mark = assistant?.mark ?? null;
    return mark === null ? <IconTile icon="Plug" size={size} /> : <AssistantMark id={mark} size={size} />;
}

/** Any app or agent with no logo of its own. */
export function AnyAssistantLogo({ size }: { size: number }) {
    const { ground, ink } = useAreaColors("automation");
    return (
        <LogoTile background={ground} size={size}>
            <HugeiconsIcon color={ink} icon={SparklesIcon} size={size * GLYPH} />
        </LogoTile>
    );
}

export function useLastUsed() {
    const t = useTranslation();
    const { language } = useLanguage();
    const now = useNow();
    return (at: number | undefined) =>
        at === undefined
            ? t("settings.hub.notUsedYet")
            : t("settings.hub.lastUsed", { when: dayInWords(at, now, t, language) });
}

export function useConnectionName() {
    const t = useTranslation();
    return (connection: McpConnection, label: string) =>
        connection.name?.trim() || label || t("settings.hub.unnamedApp");
}

/** What tells apart connections that go by the same name. */
function useTwinDetail() {
    const t = useTranslation();
    const { language } = useLanguage();
    const now = useNow();
    const { use24Hour } = useDisplaySettings().state;
    return ({ createdAt, kind }: McpConnection) =>
        [
            kind === "apiKey" ? t("settings.assistants.apiKey") : null,
            t("settings.assistants.connectedOn", { date: momentInWords(createdAt, { language, now, t, use24Hour }) }),
        ].filter((part) => part !== null);
}

export interface DisconnectOptions {
    connectionId: string;
    /** Says which one it is, beside another of the same name. */
    detail?: string;
    name: string;
    onDone?: () => void;
    /** The app stays connected through another one. */
    othersStay?: boolean;
    revoke: RevokeMcpConnection;
}

/** Asks first. A failure is said in an alert, and the connection stays listed. */
export function useDisconnect({ connectionId, detail, name, onDone, othersStay = false, revoke }: DisconnectOptions) {
    const t = useTranslation();
    const [busy, setBusy] = useState(false);
    const run = () => {
        setBusy(true);
        revoke(connectionId)
            .then(() => onDone?.())
            .catch(() => Alert.alert(t("settings.assistants.disconnectFailed")))
            .finally(() => setBusy(false));
    };
    const body = t(othersStay ? "settings.assistants.disconnectOneBody" : "settings.assistants.disconnectBody");
    const confirm = () =>
        Alert.alert(t("settings.assistants.disconnectTitle", { name }), detail ? `${detail}\n\n${body}` : body, [
            { style: "cancel", text: t("common.cancel") },
            { onPress: run, style: "destructive", text: t("settings.assistants.disconnect") },
        ]);
    return { busy, confirm };
}

export interface ConnectedItem {
    connection: McpConnection;
    /** For a connection with no name of its own. */
    label: string;
    /** Its app has another connection. */
    othersStay: boolean;
}

/** Every connection with its own way out. */
export function ConnectedCard({ items, revoke }: { items: readonly ConnectedItem[]; revoke: RevokeMcpConnection }) {
    const t = useTranslation();
    const connectionName = useConnectionName();
    const names = items.map(({ connection, label }) => connectionName(connection, label));
    return (
        <SettingsCard title={t("settings.assistants.connectedSection")}>
            {items.map(({ connection, othersStay }, index) => {
                const name = names[index] ?? "";
                return (
                    <ConnectedRow
                        connection={connection}
                        key={connection.id}
                        name={name}
                        othersStay={othersStay}
                        revoke={revoke}
                        twin={names.filter((other) => other === name).length > 1}
                    />
                );
            })}
        </SettingsCard>
    );
}

function ConnectedRow({
    connection,
    name,
    othersStay,
    revoke,
    twin,
}: {
    connection: McpConnection;
    name: string;
    othersStay: boolean;
    revoke: RevokeMcpConnection;
    /** Another connection has the same name. */
    twin: boolean;
}) {
    const t = useTranslation();
    const largeText = useAccessibilityTextSize();
    const lastUsed = useLastUsed();
    const twinDetail = useTwinDetail();
    const detail = [...(twin ? twinDetail(connection) : []), lastUsed(connection.lastUsedAt)].join(" · ");
    const { busy, confirm } = useDisconnect({
        connectionId: connection.id,
        detail: twin ? detail : undefined,
        name,
        othersStay,
        revoke,
    });
    const disconnect = (
        <Pressable
            accessibilityLabel={[t("settings.assistants.disconnect"), name, twin ? detail : null]
                .filter(Boolean)
                .join(", ")}
            accessibilityRole="button"
            accessibilityState={{ busy, disabled: busy }}
            className="min-h-11 justify-center active:opacity-60"
            disabled={busy}
            onPress={confirm}
            style={busy ? { opacity: BUSY_OPACITY } : undefined}
        >
            <Text className="text-subtitle text-danger">{t("settings.assistants.disconnect")}</Text>
        </Pressable>
    );
    return (
        <RowShell below={largeText ? disconnect : undefined} detail={detail} title={name}>
            {largeText ? null : disconnect}
        </RowShell>
    );
}
