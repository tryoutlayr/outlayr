import type { ImportApp } from "@outlayr/importer/import-app";
import { Stack, useNavigation, useRouter } from "expo-router";
import { useState } from "react";

import { ContentSheet } from "@/components/content-sheet";
import { SettingsAction } from "@/components/settings/settings-action";
import { SettingsCard } from "@/components/settings/settings-card";
import { StepList } from "@/components/settings/step-list";
import { useDatabase } from "@/contexts/local-data-context";
import { IMPORT_APP_NAMES } from "@/domain/import-apps";
import type { TranslationKey } from "@/i18n/catalog";
import { useTranslation } from "@/i18n/context";
import { useAppImportSession } from "@/lib/app-import-session";
import { notifyFailure } from "@/lib/notify";
import { loadAppImportBackupCommand } from "@/state/app-import-commands";
import { SILENT } from "@/state/atom-command";
import { useAtomAction } from "@/state/use-atom-action";

import { LogoPair } from "./components/logo-pair";
import { useImportPaths } from "./paths";

const GUIDE: Record<ImportApp, { fileHint: TranslationKey; steps: readonly TranslationKey[] }> = {
    bluecoins: {
        fileHint: "appImport.intro.bluecoins.fileHint",
        steps: [
            "appImport.intro.bluecoins.step1",
            "appImport.intro.bluecoins.step2",
            "appImport.intro.bluecoins.step3",
        ],
    },
    churupitos: {
        fileHint: "appImport.intro.churupitos.fileHint",
        steps: [
            "appImport.intro.churupitos.step1",
            "appImport.intro.churupitos.step2",
            "appImport.intro.churupitos.step3",
        ],
    },
    moneyManager: {
        fileHint: "appImport.intro.fileHint",
        steps: ["appImport.intro.step1", "appImport.intro.step2", "appImport.intro.step3"],
    },
    moneyPro: {
        fileHint: "appImport.intro.moneyPro.fileHint",
        steps: ["appImport.intro.moneyPro.step1", "appImport.intro.moneyPro.step2", "appImport.intro.moneyPro.step3"],
    },
    rial: {
        fileHint: "appImport.intro.rial.fileHint",
        steps: ["appImport.intro.rial.step1", "appImport.intro.rial.step2", "appImport.intro.rial.step3"],
    },
    tuCaja: {
        fileHint: "appImport.intro.tuCaja.fileHint",
        steps: ["appImport.intro.tuCaja.step1", "appImport.intro.tuCaja.step2", "appImport.intro.tuCaja.step3"],
    },
};

export function AppImportIntro() {
    const db = useDatabase();
    const router = useRouter();
    const navigation = useNavigation();
    const t = useTranslation();
    const { app } = useAppImportSession();
    const { paths } = useImportPaths();
    const [busy, setBusy] = useState(false);
    const { fileHint, steps } = GUIDE[app];
    const title = t("appImport.intro.from", { app: IMPORT_APP_NAMES[app] });
    const load = useAtomAction(
        loadAppImportBackupCommand,
        {
            onFailure: () =>
                notifyFailure({ body: t("alerts.transfer.unreadableFile"), title: t("appImport.wrongFile.eyebrow") }),
            onSettled: () => setBusy(false),
            onSuccess: (outcome) => {
                // Closed while the file was read: a replace would take the page under the sheet.
                if (outcome.kind === "cancelled" || !navigation.isFocused()) {
                    return;
                }
                // Pushed over a sheet, iOS would show the whole import as a stack of cards.
                router.replace(outcome.kind === "ready" ? paths.overview : paths.wrongFile);
            },
        },
        SILENT
    );

    const choose = () => {
        setBusy(true);
        load({ db, source: null });
    };

    return (
        <ContentSheet closePlacement="left" title={title}>
            <Stack.Screen options={{ title }} />
            <LogoPair source={app} />
            <SettingsCard footer={t(fileHint)}>
                <StepList steps={steps.map((step) => t(step))} />
            </SettingsCard>
            <SettingsAction
                busy={busy}
                busyLabel={t("appImport.intro.reading")}
                disabled={busy}
                label={t("appImport.intro.chooseFile")}
                onPress={choose}
            />
        </ContentSheet>
    );
}
