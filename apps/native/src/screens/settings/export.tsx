import { CSV_HEADER } from "@outlayr/money/transaction-csv";
import * as Cause from "effect/Cause";
import { useState } from "react";
import { Platform, View } from "react-native";

import { LinkRow } from "@/components/list/list-row";
import { AreaPage } from "@/components/settings/area-page";
import { FailureCard } from "@/components/settings/failure-card";
import { LedgerCount } from "@/components/settings/ledger-count";
import { SettingsAction } from "@/components/settings/settings-action";
import { SettingsCard } from "@/components/settings/settings-card";
import { Text } from "@/components/text";
import { cn } from "@/components/tw";
import { useDatabase } from "@/contexts/local-data-context";
import { useTransactionCount } from "@/data/transactions";
import { exportFileName } from "@/data/transfer-core";
import { usePageFailure } from "@/hooks/use-page-failure";
import type { TranslationKey } from "@/i18n/catalog";
import { useTranslation } from "@/i18n/context";
import { archiveFileName } from "@/lib/archive";
import { TransferError } from "@/lib/data-transfer";
import { photoFiles, storedPhotosBase64 } from "@/lib/photo-storage";
import { SILENT } from "@/state/atom-command";
import { exportArchiveFileCommand, exportCsvCommand } from "@/state/settings-flow-commands";
import { useAtomAction } from "@/state/use-atom-action";

/** A `SettingsCard`'s title, over words and a button that no card holds. */
const TITLE_CLASS = Platform.OS === "android" ? "text-m3-primary" : "text-muted";

/** Named so a CSV is not taken for a backup: a restore from it comes back thinner. */
const OMITTED = [
    "settings.export.omittedDetails",
    "settings.export.omittedPhotos",
    "settings.export.omittedLook",
    "settings.export.omittedRecurrence",
] as const satisfies readonly TranslationKey[];

export function ExportData() {
    const db = useDatabase();
    const t = useTranslation();
    const count = useTransactionCount(db);
    const [busy, setBusy] = useState<"archive" | "csv" | null>(null);
    const { clear, fail, failure } = usePageFailure();
    const handlers = {
        onFailure: (cause: Cause.Cause<unknown>) => {
            const error = Cause.squash(cause);
            fail({
                body: error instanceof TransferError ? t(error.key) : t("settings.export.failedBody"),
                title: t("settings.export.failedTitle"),
            });
        },
        onSettled: () => setBusy(null),
    };
    const exportCsv = useAtomAction(exportCsvCommand, handlers, SILENT);
    const exportArchive = useAtomAction(exportArchiveFileCommand, handlers, SILENT);

    const shareOf = (name: string, mime: string, shareTitle: TranslationKey) => ({
        dialogTitle: t(shareTitle),
        fileName: name,
        mimeType: mime,
        onBuilt: () => setBusy(null),
    });

    const runArchive = () => {
        clear();
        setBusy("archive");
        exportArchive({
            db,
            files: photoFiles,
            photos: storedPhotosBase64,
            ...shareOf(archiveFileName(new Date()), "application/json", "settings.export.archiveShareTitle"),
        });
    };

    const run = () => {
        clear();
        setBusy("csv");
        exportCsv({ db, ...shareOf(exportFileName(new Date()), "text/csv", "settings.export.shareTitle") });
    };

    return (
        <AreaPage
            area="data"
            header={
                <LedgerCount
                    caption={count === 1 ? t("settings.export.transaction") : t("settings.export.transactions")}
                    count={count}
                />
            }
            title={t("nav.settings.export")}
        >
            <FailureCard failure={failure} />
            <View className="px-1 pt-1 pb-5">
                <Text accessibilityRole="header" className={cn("text-caption font-sans-bold", TITLE_CLASS)}>
                    CSV
                </Text>
                <Text className="text-subtitle text-foreground pt-3 pb-4">{t("settings.export.footer")}</Text>
                <View className="-mx-1">
                    <SettingsAction
                        busy={busy === "csv"}
                        busyLabel={t("settings.export.preparing")}
                        disabled={busy !== null || count === 0}
                        label={t("settings.export.action")}
                        onPress={run}
                    />
                </View>
            </View>

            <View style={busy === "csv" ? { opacity: 0.4 } : undefined}>
                <SettingsCard footer={t("settings.export.archiveNote")} title={t("settings.export.archiveTitle")}>
                    <LinkRow
                        icon="Download01"
                        onPress={busy === null ? runArchive : undefined}
                        tint="teal"
                        title={t(
                            busy === "archive" ? "settings.export.preparingArchive" : "settings.export.archiveAction"
                        )}
                    />
                </SettingsCard>
            </View>

            <SettingsCard footer={t("settings.export.columnsNote")} title={t("settings.export.columns")}>
                {CSV_HEADER.map((column) => (
                    <LinkRow key={column} title={column} />
                ))}
            </SettingsCard>

            <SettingsCard footer={t("settings.export.omittedNote")} title={t("settings.export.omitted")}>
                {OMITTED.map((key) => (
                    <LinkRow key={key} title={t(key)} />
                ))}
            </SettingsCard>
        </AreaPage>
    );
}
