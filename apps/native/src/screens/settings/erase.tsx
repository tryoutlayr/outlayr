import * as Cause from "effect/Cause";
import { useRouter } from "expo-router";
import { Alert, View } from "react-native";

import { LinkRow, SettingsSection } from "@/components/list/list-row";
import { MonoLabel } from "@/components/mono-label";
import { SettingsScreen } from "@/components/settings/settings-screen";
import { Text } from "@/components/text";
import { useDatabase } from "@/contexts/local-data-context";
import type { EraseResidue, EraseScope } from "@/data/erase";
import { ownsActiveLedger } from "@/data/profile-registry";
import { useTransactionCount } from "@/data/transactions";
import type { TranslationKey } from "@/i18n/catalog";
import { useTranslation } from "@/i18n/context";
import { activeProfileId } from "@/lib/active-profile";
import { useAuthSession } from "@/lib/auth-session";
import { RESIDUE_STORES } from "@/lib/erase-residue";
import { notifyFailure } from "@/lib/notify";
import { clearStoredPhotos } from "@/lib/photo-storage";
import { clearSpotlight } from "@/lib/spotlight";
import { useInDetailPane } from "@/navigation/list-detail";
import { SILENT } from "@/state/atom-command";
import { eraseDataCommand, eraseEverythingCommand } from "@/state/lifecycle-commands";
import { useAtomAction } from "@/state/use-atom-action";

const RESIDUE: EraseResidue = { clearSpotlight, clearStoredPhotos };

function footerOf(owned: boolean, inPersonal: boolean): TranslationKey {
    if (!owned) {
        return "settings.data.ownerOnly";
    }
    return inPersonal ? "settings.erase.footer" : "settings.erase.profileFooter";
}

export function EraseData() {
    const db = useDatabase();
    const router = useRouter();
    const t = useTranslation();
    const { accountId, billingId } = useAuthSession();
    const inDetailPane = useInDetailPane();
    const count = useTransactionCount(db);
    const owned = ownsActiveLedger();
    const inPersonal = activeProfileId() === undefined;
    const outcome = {
        onFailure: (cause: Cause.Cause<unknown>) => {
            console.error("Erase failed", Cause.squash(cause));
            notifyFailure({
                body: t("settings.erase.failedBody"),
                title: t("settings.erase.failedTitle"),
            });
        },
        onSuccess: () => {
            // A detail pane has no screen to pop: it stays, with the counts it now shows.
            if (!inDetailPane) {
                router.back();
            }
        },
    };
    const eraseData = useAtomAction(eraseDataCommand, outcome, SILENT);
    const eraseEverything = useAtomAction(eraseEverythingCommand, outcome, SILENT);

    const confirm = (erase: () => void, title: TranslationKey, message: TranslationKey) => {
        Alert.alert(t(title), t(message), [
            { style: "cancel", text: t("common.cancel") },
            { onPress: erase, style: "destructive", text: t("settings.erase.action") },
        ]);
    };
    const eraseScope = (scope: EraseScope) => () => eraseData({ db, residue: RESIDUE, scope });

    return (
        <SettingsScreen>
            <View className="gap-1 pt-6">
                <MonoLabel>{t("settings.erase.onThisDevice")}</MonoLabel>
                <Text className="font-sans-semibold text-foreground text-hero tabular-nums">{count}</Text>
                <Text className="text-muted text-subtitle">
                    {count === 1 ? t("settings.erase.transactionLogged") : t("settings.erase.transactionsLogged")}
                </Text>
            </View>

            <SettingsSection footer={t(footerOf(owned, inPersonal))} title={t("settings.erase.section")}>
                <LinkRow
                    destructive={owned}
                    icon="Delete02"
                    noChevron
                    onPress={
                        owned
                            ? () =>
                                  confirm(
                                      eraseScope("transactions"),
                                      "settings.erase.confirmTransactionsTitle",
                                      "settings.erase.confirmTransactionsBody"
                                  )
                            : undefined
                    }
                    title={t("settings.erase.transactionsOnly")}
                />
                {inPersonal ? (
                    <LinkRow
                        destructive
                        icon="Delete02"
                        noChevron
                        onPress={() =>
                            confirm(
                                () => eraseEverything({ accountId, billingId, db, stores: RESIDUE_STORES }),
                                "settings.erase.confirmEverythingTitle",
                                "settings.erase.confirmEverythingBody"
                            )
                        }
                        title={t("settings.erase.everything")}
                    />
                ) : (
                    <LinkRow
                        destructive={owned}
                        icon="Delete02"
                        noChevron
                        onPress={
                            owned
                                ? () =>
                                      confirm(
                                          eraseScope("everything"),
                                          "settings.erase.confirmBudgetsTitle",
                                          "settings.erase.confirmBudgetsBody"
                                      )
                                : undefined
                        }
                        title={t("settings.erase.transactionsAndBudgets")}
                    />
                )}
            </SettingsSection>
        </SettingsScreen>
    );
}
