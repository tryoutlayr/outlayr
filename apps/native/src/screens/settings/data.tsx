import type { ImportApp } from "@outlayr/importer/import-app";
import { useRouter } from "expo-router";
import { useState } from "react";

import { UndoImportRow } from "@/components/import-flow/undo-import-row";
import { LinkRow } from "@/components/list/list-row";
import { AreaPage } from "@/components/settings/area-page";
import { LedgerCount } from "@/components/settings/ledger-count";
import { LogoGrid } from "@/components/settings/logo-grid";
import { RowAnchor, RowFocus } from "@/components/settings/row-focus";
import { SettingsCard } from "@/components/settings/settings-card";
import { useDatabase } from "@/contexts/local-data-context";
import { useOpenProfile } from "@/data/open-profile";
import { useDeletedCount } from "@/data/settings-counts";
import { useTransactionCount } from "@/data/transactions";
import { IMPORT_APP_NAMES } from "@/domain/import-apps";
import { IMPORT_PATHS } from "@/domain/import-paths";
import { useTranslation } from "@/i18n/context";
import { appImportSession } from "@/lib/app-import-session";
import { SourceLogo } from "@/screens/import/components/parts";
import { NotionImport } from "@/screens/import/notion-import";

const LOGO = 44;

const SOURCES = [
    "churupitos",
    "bluecoins",
    "rial",
    "notion",
    "tuCaja",
    "moneyPro",
    "moneyManager",
] as const satisfies readonly (ImportApp | "notion")[];

export function DataSettings() {
    const db = useDatabase();
    const router = useRouter();
    const t = useTranslation();
    const count = useTransactionCount(db);
    const deletedCount = useDeletedCount(db);
    const profile = useOpenProfile();
    const [notionTaps, setNotionTaps] = useState(0);

    const openGuide = (app: ImportApp) => {
        appImportSession.selectApp(app);
        router.push(IMPORT_PATHS.ledger.intro);
    };
    const sources = SOURCES.map((source) => ({
        id: source,
        label: source === "notion" ? t("appImport.sources.notion") : IMPORT_APP_NAMES[source],
        logo: <SourceLogo size={LOGO} source={source} />,
        onPress: () => (source === "notion" ? setNotionTaps((taps) => taps + 1) : openGuide(source)),
    }));

    return (
        <>
            <RowFocus>
                {(scroll) => (
                    <AreaPage
                        {...scroll}
                        area="data"
                        header={
                            <LedgerCount
                                caption={
                                    profile === null
                                        ? t("settings.data.onThisDevice", { count })
                                        : t("settings.data.inProfile", { count, profile: profile.name })
                                }
                                count={count}
                            />
                        }
                        title={t("settings.section.data")}
                    >
                        <SettingsCard title={t("settings.data.bring")}>
                            <LogoGrid items={sources} layout="rail" />
                        </SettingsCard>
                        <SettingsCard title={t("settings.data.yours")}>
                            <RowAnchor id="import">
                                <LinkRow
                                    icon="Download01"
                                    onPress={() => router.push("/import")}
                                    title={t("settings.data.importFile")}
                                />
                            </RowAnchor>
                            <UndoImportRow />
                            <LinkRow
                                detail={t("settings.data.exportDetail")}
                                icon="Upload01"
                                onPress={() => router.push("/settings/export")}
                                title={t("settings.controls.export")}
                            />
                            <LinkRow
                                icon="Refresh01"
                                onPress={() => router.push("/settings/restore")}
                                title={t("nav.settings.restore")}
                            />
                        </SettingsCard>
                        <SettingsCard>
                            <LinkRow
                                icon="Clock01"
                                onPress={() => router.push("/settings/deleted")}
                                tint="stone"
                                title={t("settings.row.deleted")}
                                value={String(deletedCount)}
                            />
                        </SettingsCard>
                        <SettingsCard>
                            <LinkRow
                                destructive
                                icon="Trash"
                                noChevron
                                onPress={() => router.push("/settings/erase")}
                                title={t("settings.row.erase")}
                            />
                        </SettingsCard>
                    </AreaPage>
                )}
            </RowFocus>
            {notionTaps > 0 ? <NotionImport taps={notionTaps} /> : null}
        </>
    );
}
