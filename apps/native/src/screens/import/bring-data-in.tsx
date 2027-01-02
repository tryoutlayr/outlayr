import { useRouter } from "expo-router";
import { useRef } from "react";

import { CategoryIconTile } from "@/components/category-icon-tile";
import { ImportSheet } from "@/components/import-sheet/import-sheet";
import type { ImportSheetHandle } from "@/components/import-sheet/import-sheet";
import { SettingsSection } from "@/components/list/list-row";
import { SettingsScreen } from "@/components/settings/settings-screen";
import { IMPORT_APP_NAMES } from "@/domain/import-apps";
import type { ImportSourceId } from "@/domain/import-sources";
import { useTranslation } from "@/i18n/context";
import { appImportSession } from "@/lib/app-import-session";
import { emailSupport } from "@/lib/support-link";
import { useColors } from "@/theme/use-colors";

import { ImportRow } from "./components/import-row";
import { SourceLogo } from "./components/parts";
import { useImportPaths } from "./paths";
import { startFileImport } from "./start-file-import";
import { notionWorkspace, useNotionConnection } from "./use-notion-connection";

export function BringDataIn() {
    const router = useRouter();
    const t = useTranslation();
    const colors = useColors();
    const { paths } = useImportPaths();
    const csvSheet = useRef<ImportSheetHandle>(null);
    const notion = useNotionConnection();
    const workspace = notionWorkspace(notion);

    const openFileImport = (sourceId: ImportSourceId) => {
        startFileImport(sourceId);
        csvSheet.current?.present();
    };

    const notionDetail = () => {
        if (workspace === null) {
            return t("appImport.sources.notionDetail");
        }
        return workspace.name === null
            ? t("appImport.notion.connected")
            : t("appImport.notion.connectedTo", { workspace: workspace.name });
    };

    const askForApp = () => emailSupport(t("appImport.sources.requestSubject"));

    return (
        <SettingsScreen>
            <SettingsSection title={t("appImport.sources.apps")}>
                <ImportRow
                    detail={t("appImport.sources.moneyManagerDetail")}
                    leading={<SourceLogo source="moneyManager" />}
                    onPress={() => {
                        appImportSession.selectApp("moneyManager");
                        router.navigate(paths.intro);
                    }}
                    testID="import-source-money-manager"
                    title={t("appImport.nav.moneyManager")}
                />
                <ImportRow
                    detail={t("appImport.sources.rialDetail")}
                    leading={<SourceLogo source="rial" />}
                    onPress={() => {
                        appImportSession.selectApp("rial");
                        router.navigate(paths.intro);
                    }}
                    testID="import-source-rial"
                    title={IMPORT_APP_NAMES.rial}
                />
                <ImportRow
                    detail={t("appImport.sources.tuCajaDetail")}
                    leading={<SourceLogo source="tuCaja" />}
                    onPress={() => {
                        appImportSession.selectApp("tuCaja");
                        router.navigate(paths.intro);
                    }}
                    testID="import-source-tu-caja"
                    title={IMPORT_APP_NAMES.tuCaja}
                />
                <ImportRow
                    detail={t("appImport.sources.churupitosDetail")}
                    leading={<SourceLogo source="churupitos" />}
                    onPress={() => {
                        appImportSession.selectApp("churupitos");
                        router.navigate(paths.intro);
                    }}
                    testID="import-source-churupitos"
                    title={IMPORT_APP_NAMES.churupitos}
                />
                <ImportRow
                    detail={t("appImport.sources.bluecoinsDetail")}
                    leading={<SourceLogo source="bluecoins" />}
                    onPress={() => {
                        appImportSession.selectApp("bluecoins");
                        router.navigate(paths.intro);
                    }}
                    testID="import-source-bluecoins"
                    title={IMPORT_APP_NAMES.bluecoins}
                />
                <ImportRow
                    detail={t("appImport.sources.moneyProDetail")}
                    leading={<SourceLogo source="moneyPro" />}
                    onPress={() => {
                        appImportSession.selectApp("moneyPro");
                        router.navigate(paths.intro);
                    }}
                    testID="import-source-money-pro"
                    title={IMPORT_APP_NAMES.moneyPro}
                />
                <ImportRow
                    detail={notionDetail()}
                    leading={<SourceLogo source="notion" />}
                    onPress={() => {
                        notion.refresh();
                        router.navigate(paths.notion);
                    }}
                    testID="import-source-notion"
                    title={t("appImport.sources.notion")}
                />
            </SettingsSection>
            <SettingsSection
                footer={t("appImport.sources.footer")}
                footerLink={{ label: t("appImport.sources.request"), onPress: askForApp }}
                title={t("appImport.sources.file")}
            >
                <ImportRow
                    detail={t("appImport.sources.csvDetail")}
                    leading={<CategoryIconTile color={colors.foreground} icon="Invoice03" size={32} type="solid" />}
                    onPress={() => openFileImport("csv")}
                    testID="import-source-csv"
                    title={t("appImport.sources.csv")}
                />
                <ImportRow
                    detail={t("appImport.sources.pdfDetail")}
                    leading={<CategoryIconTile color={colors.foreground} icon="Pdf01" size={32} type="solid" />}
                    onPress={() => openFileImport("pdf")}
                    testID="import-source-pdf"
                    title={t("appImport.sources.pdf")}
                />
            </SettingsSection>
            <ImportSheet ref={csvSheet} />
        </SettingsScreen>
    );
}
