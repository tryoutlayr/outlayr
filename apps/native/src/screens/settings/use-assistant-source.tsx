import { AssistantMark } from "@/components/assistant-mark";
import { ASSISTANTS, OTHER_ASSISTANTS } from "@/domain/assistants";
import { useMcpConnections } from "@/hooks/use-mcp-connections";
import { useTranslation } from "@/i18n/context";
import { usePageRouter } from "@/navigation/page-router";

import { ConnectedAppLogo, useLastUsed } from "./assistant-parts";
import type { ConnectionSource } from "./connections";

export function useAssistantSource(): ConnectionSource {
    const router = usePageRouter();
    const t = useTranslation();
    const lastUsed = useLastUsed();
    const result = useMcpConnections();
    const apps = result.kind === "ready" ? result.apps : [];
    return {
        connections: apps.map((app) => ({
            detail: lastUsed(app.lastUsedAt),
            id: `assistant-${app.key}`,
            logo: (size) => <ConnectedAppLogo assistant={app.assistant} size={size} />,
            onPress: () =>
                router.push({
                    // Not the key: it holds a name the router would decode, and two apps could end up as one.
                    params: { id: app.connections[0]?.id ?? "" },
                    pathname: "/settings/integrations/connected/[id]",
                }),
            state: "active",
            title: app.label === "" ? t("settings.hub.unnamedApp") : app.label,
        })),
        offers: ASSISTANTS.filter(
            ({ id }) => id === OTHER_ASSISTANTS || !apps.some((app) => app.assistant?.id === id)
        ).map(({ id, mark, name, nameKey }) => ({
            id,
            label: nameKey === undefined ? name : t(nameKey),
            logo: <AssistantMark id={mark ?? "vscode"} size={40} />,
            onPress: () => router.push({ params: { id }, pathname: "/settings/integrations/assistant/[id]" }),
        })),
    };
}
