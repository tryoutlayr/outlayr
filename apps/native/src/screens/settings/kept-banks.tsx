import { RegistryContext } from "@effect/atom-react/RegistryContext";
import * as Cause from "effect/Cause";
import { useNavigation } from "expo-router";
import { useContext, useState } from "react";
import { AccessibilityInfo, Alert, Pressable } from "react-native";
import Animated, { FadeOut, LinearTransition } from "react-native-reanimated";

import { BusyText } from "@/components/busy-text";
import { RowShell } from "@/components/list/row-shell";
import { BankLogo } from "@/components/settings/connection-logo";
import { CONNECTION_ROW_LOGO } from "@/components/settings/connection-row";
import { SettingsCard } from "@/components/settings/settings-card";
import { Text } from "@/components/text";
import { cn } from "@/components/tw";
import { formatTargetDate } from "@/domain/dates";
import { keptAccountTitle } from "@/domain/linked-banks";
import type { KeptBankAccount } from "@/domain/linked-banks";
import { useAccessibilityTextSize } from "@/hooks/use-accessibility-text-size";
import { useLongWait } from "@/hooks/use-long-wait";
import { useLanguage, useTranslation } from "@/i18n/context";
import { useLatest } from "@/lib/lifecycle";
import { notifyFailure } from "@/lib/notify";
import { useHaptics } from "@/lib/use-haptics";
import { SILENT } from "@/state/atom-command";
import { deleteKeptBankCommand } from "@/state/banking-commands";
import { fireAtomCommand } from "@/state/use-atom-action";
import { EASE_OUT } from "@/theme/motion";
import { useColors } from "@/theme/use-colors";

const LEAVE = FadeOut.duration(160);
const CLOSE_UP = LinearTransition.duration(220).easing(EASE_OUT);

type Deletion = "deleting" | "refused";

type KeptDeletion = ReturnType<typeof useKeptDeletion>;

/** Lives with the page, not the rows: a plan that comes back mid-delete swaps the whole page under them. */
export function useKeptDeletion(accounts: readonly KeptBankAccount[], remove = deleteKeptBankCommand) {
    const t = useTranslation();
    const registry = useContext(RegistryContext);
    const navigation = useNavigation();
    const haptics = useHaptics();
    const [deletions, setDeletions] = useState<ReadonlyMap<string, Deletion>>(new Map());
    const latest = useLatest(accounts);

    const mark = (id: KeptBankAccount["id"], deletion: Deletion) =>
        setDeletions((current) => new Map(current).set(id, deletion));

    const refuse = (account: KeptBankAccount) => {
        // The answer can get lost on a delete that worked.
        if (!latest.current.some(({ id }) => id === account.id)) {
            return;
        }
        const failure = t("settings.banks.kept.failed");
        mark(account.id, "refused");
        haptics("error");
        if (navigation.isFocused()) {
            AccessibilityInfo.announceForAccessibility(failure);
        } else {
            notifyFailure({ body: failure, title: keptAccountTitle(account) });
        }
    };

    const start = (account: KeptBankAccount) => {
        // Linked again while the alert was up, the same id would now unlink a working bank.
        if (!latest.current.some(({ id }) => id === account.id)) {
            return;
        }
        mark(account.id, "deleting");
        AccessibilityInfo.announceForAccessibility(t("settings.banks.kept.deleting"));
        fireAtomCommand(
            registry,
            remove,
            { id: account.id },
            {
                onFailure: (cause) => {
                    console.warn("[outlayr] kept bank delete failed", Cause.pretty(cause));
                    refuse(account);
                },
                // Still deleting until the overview drops the account, which takes its row with it.
                onSuccess: (deleted) => {
                    if (deleted) {
                        haptics("success");
                    } else {
                        refuse(account);
                    }
                },
            },
            SILENT
        );
    };

    const ask = (account: KeptBankAccount) =>
        Alert.alert(
            t("settings.banks.kept.confirmTitle", { account: keptAccountTitle(account) }),
            t("settings.banks.kept.confirmBody"),
            [
                { style: "cancel", text: t("common.cancel") },
                { onPress: () => start(account), style: "destructive", text: t("common.delete") },
            ]
        );

    return { ask, deletions };
}

interface KeptBanksProps {
    accounts: readonly KeptBankAccount[];
    deletion: KeptDeletion;
    planBack: boolean;
    title?: string;
}

/** The accounts whose records stay after the plan ended, until when, and the way to delete them now. */
export function KeptBanks({ accounts, deletion, planBack, title }: KeptBanksProps) {
    const t = useTranslation();
    const { language } = useLanguage();
    if (accounts.length === 0) {
        return null;
    }
    const rows = accounts.map((account) => ({
        account,
        date: account.deletesAt === null ? null : formatTargetDate(new Date(account.deletesAt), language),
    }));
    const dates = new Set(rows.map(({ date }) => date));
    const [date] = dates;
    const mixed = dates.size > 1;
    let footer = t("settings.banks.kept.footerEach");
    if (!mixed && date) {
        footer = t("settings.banks.kept.footer", { date });
    } else if (!mixed) {
        // A plan that just ended again has no date until the server's daily run.
        footer = t(planBack ? "settings.banks.kept.footerBack" : "settings.banks.kept.footerYear");
    }

    return (
        <Animated.View className={title ? "pt-2.5" : "pt-5"} exiting={LEAVE}>
            <SettingsCard footer={footer} title={title}>
                {rows.map((row) => (
                    <Animated.View exiting={LEAVE} key={row.account.id} layout={CLOSE_UP}>
                        <KeptRow
                            account={row.account}
                            date={mixed ? row.date : null}
                            deletion={deletion.deletions.get(row.account.id)}
                            onDelete={() => deletion.ask(row.account)}
                        />
                    </Animated.View>
                ))}
            </SettingsCard>
        </Animated.View>
    );
}

function KeptRow({
    account,
    date,
    deletion,
    onDelete,
}: {
    account: KeptBankAccount;
    date: string | null;
    deletion: Deletion | undefined;
    onDelete: () => void;
}) {
    const t = useTranslation();
    const colors = useColors();
    const largeText = useAccessibilityTextSize();
    const deleting = deletion === "deleting";
    const refused = deletion === "refused";
    const slow = useLongWait(deleting);
    const title = keptAccountTitle(account);
    const until = date === null ? null : t("settings.banks.kept.until", { date });
    const failure = refused ? t("settings.banks.kept.failed") : null;

    const action = (
        <Pressable
            accessibilityLabel={
                deleting ? t("settings.banks.kept.deleting") : t("settings.banks.kept.deleteLabel", { account: title })
            }
            accessibilityRole="button"
            accessibilityState={{ busy: deleting, disabled: deleting }}
            className={cn("min-h-11 justify-center active:opacity-60", largeText ? undefined : "shrink")}
            disabled={deleting}
            hitSlop={8}
            onPress={onDelete}
        >
            {slow ? (
                <BusyText className="text-caption font-sans-semibold" color={colors.danger}>
                    {t("settings.banks.kept.deleting")}
                </BusyText>
            ) : (
                <Text className="text-danger text-caption font-sans-semibold">{t("settings.banks.kept.delete")}</Text>
            )}
        </Pressable>
    );

    return (
        <RowShell
            attention={refused}
            // Beside its logo, text this large would leave the action no room.
            below={largeText ? action : undefined}
            detail={until && failure ? `${until}. ${failure}` : (failure ?? until ?? undefined)}
            leading={<BankLogo institution={account.institution} size={CONNECTION_ROW_LOGO} />}
            title={title}
        >
            {largeText ? null : action}
        </RowShell>
    );
}
