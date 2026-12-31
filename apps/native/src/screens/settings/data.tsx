import { useRouter } from "expo-router";

import { UndoImportRow } from "@/components/import-flow/undo-import-row";
import { LinkRow } from "@/components/list/list-row";
import { AreaPage } from "@/components/settings/area-page";
import { DataActions } from "@/components/settings/data-actions";
import { RowAnchor, RowFocus } from "@/components/settings/row-focus";
import { SettingsCard } from "@/components/settings/settings-card";
import { useDatabase } from "@/contexts/local-data-context";
import { useDeletedCount } from "@/data/settings-counts";
import { useTranslation } from "@/i18n/context";

export function DataSettings() {
    const router = useRouter();
    const t = useTranslation();
    const deletedCount = useDeletedCount(useDatabase());
    return (
        <RowFocus>
            {(scroll) => (
                <AreaPage {...scroll} area="data" title={t("settings.section.data")}>
                    <SettingsCard>
                        <RowAnchor id="import">
                            <DataActions
                                onExport={() => router.push("/settings/export")}
                                onImport={() => router.push("/import")}
                                onRestore={() => router.push("/settings/restore")}
                            />
                        </RowAnchor>
                        <UndoImportRow />
                        <LinkRow
                            icon="History"
                            onPress={() => router.push("/settings/deleted")}
                            title={t("settings.row.deleted")}
                            value={deletedCount > 0 ? String(deletedCount) : undefined}
                        />
                        <LinkRow
                            destructive
                            icon="Trash"
                            onPress={() => router.push("/settings/erase")}
                            title={t("settings.row.erase")}
                        />
                    </SettingsCard>
                </AreaPage>
            )}
        </RowFocus>
    );
}
