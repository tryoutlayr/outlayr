import * as Cause from "effect/Cause";
import { useRouter } from "expo-router";
import { useState } from "react";
import { Alert, View } from "react-native";

import { LinkRow } from "@/components/list/list-row";
import { AreaPage } from "@/components/settings/area-page";
import { FailureCard } from "@/components/settings/failure-card";
import { LedgerCount } from "@/components/settings/ledger-count";
import { SettingsCard } from "@/components/settings/settings-card";
import { useDatabase } from "@/contexts/local-data-context";
import type { EraseScope } from "@/data/erase";
import { useOpenProfile } from "@/data/open-profile";
import { ownsActiveLedger } from "@/data/profile-registry";
import { useTransactionCount } from "@/data/transactions";
import { usePageFailure } from "@/hooks/use-page-failure";
import type { TranslationKey } from "@/i18n/catalog";
import { useTranslation } from "@/i18n/context";
import { activeProfileId } from "@/lib/active-profile";
import { useAuthSession } from "@/lib/auth-session";
import { residueStores } from "@/lib/erase-residue";
import { useInDetailPane } from "@/navigation/list-detail";
import { SILENT } from "@/state/atom-command";
import { eraseDataCommand, eraseEverythingCommand } from "@/state/lifecycle-commands";
import { useAtomAction } from "@/state/use-atom-action";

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
    const profile = useOpenProfile();
    const [erasing, setErasing] = useState<EraseScope | null>(null);
    const { clear, fail, failure } = usePageFailure();
    const outcome = {
        onFailure: (cause: Cause.Cause<unknown>) => {
            console.error("Erase failed", Cause.squash(cause));
            fail({
                body: t("settings.erase.failedBody"),
                title: t("settings.erase.failedTitle"),
            });
        },
        onSettled: () => setErasing(null),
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
    const started = (scope: EraseScope) => {
        clear();
        setErasing(scope);
    };
    const eraseScope = (scope: EraseScope) => () => {
        eraseData({ db, scope, stores: residueStores(db) });
        started(scope);
    };

    return (
        <AreaPage
            area="data"
            header={
                <LedgerCount
                    caption={
                        count === 1 ? t("settings.erase.transactionLogged") : t("settings.erase.transactionsLogged")
                    }
                    count={count}
                />
            }
            title={t("nav.settings.erase")}
        >
            <FailureCard failure={failure} />
            <SettingsCard
                footer={t(footerOf(owned, inPersonal))}
                title={profile?.name ?? t("settings.erase.onThisDevice")}
            >
                <EraseRow
                    erasing={erasing === "transactions"}
                    onPress={
                        owned && erasing === null
                            ? () =>
                                  confirm(
                                      eraseScope("transactions"),
                                      "settings.erase.confirmTransactionsTitle",
                                      "settings.erase.confirmTransactionsBody"
                                  )
                            : undefined
                    }
                    owned={owned}
                    title={t("settings.erase.transactionsOnly")}
                />
                {inPersonal ? (
                    <EraseRow
                        erasing={erasing === "everything"}
                        onPress={
                            erasing === null
                                ? () =>
                                      confirm(
                                          () => {
                                              eraseEverything({
                                                  accountId,
                                                  billingId,
                                                  db,
                                                  stores: residueStores(db),
                                              });
                                              started("everything");
                                          },
                                          "settings.erase.confirmEverythingTitle",
                                          "settings.erase.confirmEverythingBody"
                                      )
                                : undefined
                        }
                        owned
                        title={t("settings.erase.everything")}
                    />
                ) : (
                    <EraseRow
                        erasing={erasing === "everything"}
                        onPress={
                            owned && erasing === null
                                ? () =>
                                      confirm(
                                          eraseScope("everything"),
                                          "settings.erase.confirmBudgetsTitle",
                                          "settings.erase.confirmBudgetsBody"
                                      )
                                : undefined
                        }
                        owned={owned}
                        title={t("settings.erase.transactionsAndBudgets")}
                    />
                )}
            </SettingsCard>
        </AreaPage>
    );
}

interface EraseRowProps {
    erasing: boolean;
    onPress: (() => void) | undefined;
    owned: boolean;
    title: string;
}

function EraseRow({ erasing, onPress, owned, title }: EraseRowProps) {
    return (
        <View
            // The row stops being a button while it runs, so the wrapper speaks for it.
            accessibilityLabel={erasing ? title : undefined}
            accessibilityRole={erasing ? "button" : undefined}
            accessibilityState={erasing ? { busy: true, disabled: true } : undefined}
            accessible={erasing}
            style={erasing ? { opacity: 0.5 } : undefined}
        >
            <LinkRow
                destructive={owned}
                icon="Trash"
                noChevron
                onPress={onPress}
                tint={owned ? undefined : "stone"}
                title={title}
            />
        </View>
    );
}
