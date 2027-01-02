import { LinkRow } from "@/components/list/list-row";
import { AreaCentered } from "@/components/settings/area-header";
import { AreaPage } from "@/components/settings/area-page";
import { ConnectionPicture, PICTURE_LOGO } from "@/components/settings/connection-picture";
import { CONNECTION_ROW_LOGO, ConnectionRow } from "@/components/settings/connection-row";
import { LogoGrid } from "@/components/settings/logo-grid";
import { RowFocus } from "@/components/settings/row-focus";
import { SettingsCard } from "@/components/settings/settings-card";
import { useDatabase } from "@/contexts/local-data-context";
import { useAutologUsage } from "@/data/autolog-cap";
import { useProLocked } from "@/hooks/use-pro-locked";
import { useTranslation } from "@/i18n/context";
import { usePageRouter } from "@/navigation/page-router";

import { workingFirst } from "./connections";
import { HubAi } from "./hub-ai";
import { HubAllowance } from "./hub-allowance";
import type { HubAllowanceProps } from "./hub-allowance";
import { HubCards } from "./hub-cards";
import { useConnections } from "./use-connections";
import type { Connections } from "./use-connections";

const THREE_WIDE: ReadonlySet<number> = new Set([3, 5, 6, 9]);

/** As many as leave the last row even, or as full as it can be. */
const columnsFor = (count: number) => (THREE_WIDE.has(count) ? 3 : 4);

export interface HubPageProps extends Connections {
    /** On the free plan, which counts what logs itself. */
    locked: boolean;
    usage: HubAllowanceProps;
}

export function Integrations() {
    const db = useDatabase();
    return <HubPage {...useConnections(db)} locked={useProLocked()} usage={useAutologUsage(db)} />;
}

export function HubPage({ apps, assistants, connected, locked, usage }: HubPageProps) {
    const db = useDatabase();
    const router = usePageRouter();
    const t = useTranslation();
    const allowance = locked ? <HubAllowance reset={usage.reset} used={usage.used} /> : null;
    const anyConnected = connected.length > 0;
    const offered = new Set(apps.map(({ id }) => id));
    let caption = t("settings.hub.neverMovesMoney");
    if (anyConnected) {
        // Only the free plan counts what logged itself.
        caption = locked
            ? t("settings.hub.loggedThisMonth", { count: usage.used })
            : t("settings.home.connected", { count: connected.length });
    }

    return (
        <RowFocus>
            {(scroll) => (
                <AreaPage
                    {...scroll}
                    area="automation"
                    footer={anyConnected ? t("settings.hub.neverMovesMoney") : undefined}
                    header={
                        <AreaCentered caption={caption}>
                            <ConnectionPicture
                                connections={(connected.length > 4 ? workingFirst(connected) : connected).map(
                                    ({ id, logo }) => ({
                                        id,
                                        logo: logo(PICTURE_LOGO),
                                    })
                                )}
                            />
                        </AreaCentered>
                    }
                    title={t("nav.settings.integrations")}
                >
                    {anyConnected ? (
                        <SettingsCard title={t("settings.hub.connected")}>
                            {connected.map(({ detail, id, logo, onPress, state, title }) => (
                                <ConnectionRow
                                    detail={detail}
                                    key={id}
                                    logo={logo(CONNECTION_ROW_LOGO)}
                                    onPress={onPress}
                                    state={state}
                                    title={title}
                                />
                            ))}
                            {allowance}
                        </SettingsCard>
                    ) : null}
                    <SettingsCard title={t("settings.hub.connectAssistant")}>
                        <LogoGrid
                            columns={assistants.length === 5 ? 5 : columnsFor(assistants.length)}
                            items={assistants}
                        />
                    </SettingsCard>
                    <SettingsCard
                        title={t(
                            offered.has("banks") && offered.has("emails")
                                ? "settings.hub.apps"
                                : "settings.hub.connectApp"
                        )}
                    >
                        <LogoGrid columns={columnsFor(apps.length)} items={apps} />
                        {anyConnected ? null : allowance}
                    </SettingsCard>
                    <HubAi db={db} />
                    <HubCards db={db} showEmpty={connected.some(({ id }) => id === "wallet")} />
                    <SettingsCard>
                        <LinkRow
                            icon="Lightbulb"
                            onPress={() => router.push("/settings/suggest")}
                            title={t("settings.hub.suggest")}
                        />
                    </SettingsCard>
                </AreaPage>
            )}
        </RowFocus>
    );
}
