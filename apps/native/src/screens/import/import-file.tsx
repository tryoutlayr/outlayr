import { useRef } from "react";

import { ContentSheet } from "@/components/content-sheet";
import { ImportSheet } from "@/components/import-sheet/import-sheet";
import type { ImportSheetHandle } from "@/components/import-sheet/import-sheet";
import { LinkRow } from "@/components/list/list-row";
import { SettingsCard } from "@/components/settings/settings-card";
import type { ImportSourceId } from "@/domain/import-sources";
import { useTranslation } from "@/i18n/context";
import { emailSupport } from "@/lib/support-link";

import { startFileImport } from "./start-file-import";

export function ImportFile() {
    const t = useTranslation();
    const sheet = useRef<ImportSheetHandle>(null);

    const open = (sourceId: ImportSourceId) => {
        startFileImport(sourceId);
        sheet.current?.present();
    };

    return (
        <ContentSheet closePlacement="left" title={t("settings.data.importFile")}>
            <SettingsCard
                footer={t("appImport.sources.footer")}
                footerLink={{
                    label: t("appImport.sources.request"),
                    onPress: () => emailSupport(t("appImport.sources.requestSubject")),
                }}
            >
                <LinkRow
                    detail={t("appImport.sources.csvDetail")}
                    noChevron
                    onPress={() => open("csv")}
                    title={t("appImport.sources.csv")}
                />
                <LinkRow
                    detail={t("appImport.sources.pdfDetail")}
                    noChevron
                    onPress={() => open("pdf")}
                    title={t("appImport.sources.pdf")}
                />
            </SettingsCard>
            <ImportSheet overSheet ref={sheet} />
        </ContentSheet>
    );
}
