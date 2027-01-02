import * as Cause from "effect/Cause";
import { useRouter } from "expo-router";
import { useState } from "react";
import { Alert } from "react-native";

import { AreaPicture } from "@/components/settings/area-header";
import { AreaPage } from "@/components/settings/area-page";
import { FailureCard } from "@/components/settings/failure-card";
import { SettingsAction } from "@/components/settings/settings-action";
import { Text } from "@/components/text";
import { useDatabase } from "@/contexts/local-data-context";
import { useOpenProfile } from "@/data/open-profile";
import { ownsActiveLedger } from "@/data/profile-registry";
import { formatFixed } from "@/domain/money";
import { usePageFailure } from "@/hooks/use-page-failure";
import { useLanguage, useTranslation } from "@/i18n/context";
import { archiveRowCount, parseArchive } from "@/lib/archive";
import type { ArchiveDocument } from "@/lib/archive";
import { TransferError } from "@/lib/data-transfer";
import { photoFiles, writePhotosBase64 } from "@/lib/photo-storage";
import { useInDetailPane } from "@/navigation/list-detail";
import { SILENT } from "@/state/atom-command";
import { restoreFromArchiveCommand } from "@/state/settings-flow-commands";
import { pickArchiveFileCommand } from "@/state/transfer-commands";
import { useAtomAction } from "@/state/use-atom-action";

export function RestoreData() {
    const db = useDatabase();
    const router = useRouter();
    const t = useTranslation();
    const inDetailPane = useInDetailPane();
    const owned = ownsActiveLedger();
    const profile = useOpenProfile();
    const { language } = useLanguage();
    const { clear, fail, failure } = usePageFailure();
    const place = profile?.name ?? t("settings.erase.onThisDevice");
    const caption = owned ? place : `${place} · ${t("transaction.move.shared")}`;
    const [restoring, setRestoring] = useState<number | null>(null);
    const restoreArchive = useAtomAction(
        restoreFromArchiveCommand,
        {
            onFailure: () => {
                fail({ body: t("settings.restore.failedBody"), title: t("settings.restore.failedTitle") });
            },
            onSettled: () => setRestoring(null),
            onSuccess: () => {
                // A detail pane has no screen to pop: it stays, showing the ledger the archive brought back.
                if (!inDetailPane) {
                    router.back();
                }
            },
        },
        SILENT
    );

    const applyArchive = (document: ArchiveDocument) => {
        setRestoring(archiveRowCount(document));
        restoreArchive({ db, document, files: photoFiles, writePhotos: () => writePhotosBase64(document.photos) });
    };

    // A restore replaces the ledger, so it is confirmed against a recognisable row count.
    const restore = useAtomAction(
        pickArchiveFileCommand,
        {
            onFailure: (cause) => {
                const error = Cause.squash(cause);
                fail({
                    body: error instanceof TransferError ? t(error.key) : t("settings.restore.failedBody"),
                    title: t("settings.restore.failedTitle"),
                });
            },
            onSuccess: (picked) => {
                if (picked == null) {
                    return;
                }
                const document = parseArchive(picked.text);
                if (document == null) {
                    fail({
                        body: t("settings.restore.badArchiveBody"),
                        title: t("settings.restore.badArchiveTitle"),
                    });
                    return;
                }
                Alert.alert(
                    t("settings.restore.confirmTitle"),
                    t("settings.restore.confirmBody", {
                        shown: formatFixed(archiveRowCount(document), 0, language),
                    }),
                    [
                        { style: "cancel", text: t("common.cancel") },
                        {
                            onPress: () => applyArchive(document),
                            style: "destructive",
                            text: t("settings.restore.confirmAction"),
                        },
                    ]
                );
            },
        },
        SILENT
    );

    return (
        <AreaPage
            area="data"
            header={<AreaPicture caption={caption} title={t("settings.restore.eyebrow")} />}
            title={t("nav.settings.restore")}
        >
            <FailureCard failure={failure} />
            <Text className="text-subtitle text-foreground px-1 pt-1 pb-4">
                {t(owned ? "settings.restore.intro" : "settings.data.ownerOnly")}
            </Text>
            <SettingsAction
                busy={restoring !== null}
                busyLabel={t("settings.restore.restoring", {
                    count: restoring ?? 0,
                    shown: formatFixed(restoring ?? 0, 0, language),
                })}
                disabled={!owned || restoring !== null}
                label={t("settings.restore.action")}
                onPress={() => {
                    clear();
                    restore(undefined);
                }}
            />
        </AreaPage>
    );
}
