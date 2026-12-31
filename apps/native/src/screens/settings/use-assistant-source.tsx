import { useRouter } from "expo-router";

import { AssistantMark } from "@/components/assistant-mark";
import { IconTile } from "@/components/settings/icon-tile";
import { useNow } from "@/data/use-now";
import { ASSISTANTS } from "@/domain/assistants";
import { useMcpConnections } from "@/hooks/use-mcp-connections";
import { useLanguage, useTranslation } from "@/i18n/context";

import { dayInWords } from "./connections";
import type { ConnectionSource } from "./connections";

/** "Others" and any app the list does not know, which is where VS Code connects too. */
const OTHERS = "others";

export function useAssistantSource(): ConnectionSource {
    const router = useRouter();
    const t = useTranslation();
    const { language } = useLanguage();
    const now = useNow();
    const result = useMcpConnections();
    const apps = result.kind === "ready" ? result.apps : [];
    const open = (id: string) => router.push({ params: { id }, pathname: "/settings/integrations/assistant/[id]" });
    return {
        connections: apps.map((app) => ({
            detail:
                app.lastUsedAt === undefined
                    ? t("settings.hub.notUsedYet")
                    : t("settings.hub.lastUsed", { when: dayInWords(app.lastUsedAt, now, t, language) }),
            id: `assistant-${app.key}`,
            logo: (size) => {
                const mark = app.assistant?.mark ?? null;
                return mark === null ? <IconTile icon="Plug" size={size} /> : <AssistantMark id={mark} size={size} />;
            },
            onPress: () => open(app.assistant?.id ?? OTHERS),
            state: "active",
            title: app.label === "" ? t("settings.hub.unnamedApp") : app.label,
        })),
        offers: ASSISTANTS.filter(({ id }) => id === OTHERS || !apps.some((app) => app.assistant?.id === id)).map(
            ({ id, mark, name, nameKey }) => ({
                id,
                label: nameKey === undefined ? name : t(nameKey),
                logo: <AssistantMark id={mark ?? "vscode"} size={40} />,
                onPress: () => open(id),
            })
        ),
    };
}
