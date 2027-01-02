import { AreaTile } from "@/components/settings/area-tile";
import { LogoStack } from "@/components/settings/logo-tile";
import { useDatabase } from "@/contexts/local-data-context";
import { useTranslation } from "@/i18n/context";
import { workingFirst } from "@/screens/settings/connections";
import { useConnected } from "@/screens/settings/use-connections";

import type { HomeTileProps } from "./tiles";

const LOGOS = 3;
const LOGO = 25;

export function AutomationTile(props: HomeTileProps) {
    const t = useTranslation();
    const connected = useConnected(useDatabase());
    const count = connected.length;
    const logos = workingFirst(connected)
        .slice(0, LOGOS)
        .map(({ id, logo }) => ({ id, logo: logo(LOGO) }));
    return (
        <AreaTile
            {...props}
            area="automation"
            art={count === 0 ? undefined : <LogoStack logos={logos} />}
            artInRow
            detail={count === 0 ? t("settings.home.connectedNone") : t("settings.home.connected", { count })}
            icon="Sparkles"
            title={t("settings.home.automation")}
        />
    );
}
