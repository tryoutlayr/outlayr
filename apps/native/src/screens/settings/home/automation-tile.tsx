import { AssistantMark } from "@/components/assistant-mark";
import { AreaTile } from "@/components/settings/area-tile";
import { LogoStack } from "@/components/settings/logo-tile";
import { useDatabase } from "@/contexts/local-data-context";
import { useMcpConnections } from "@/hooks/use-mcp-connections";
import { useTranslation } from "@/i18n/context";
import { useHubAutologRows } from "@/screens/settings/hub-autolog-rows";

import type { HomeTileProps } from "./tiles";

const LOGOS = 3;
const LOGO = 25;

export function AutomationTile(props: HomeTileProps) {
    const t = useTranslation();
    const sources = useHubAutologRows(useDatabase()).filter((row) => row.on);
    const connections = useMcpConnections();
    const apps = connections.kind === "ready" ? connections.apps : [];
    const count = sources.length + apps.length;
    const logos = apps.flatMap(({ assistant, key }) =>
        assistant === null || assistant.id === "others"
            ? []
            : [{ id: key, logo: <AssistantMark id={assistant.id} size={LOGO} /> }]
    );
    return (
        <AreaTile
            {...props}
            area="automation"
            art={logos.length === 0 ? undefined : <LogoStack logos={logos.slice(0, LOGOS)} />}
            detail={count === 0 ? t("settings.home.connectedNone") : t("settings.home.connected", { count })}
            icon="Sparkles"
            title={t("settings.home.automation")}
        />
    );
}
