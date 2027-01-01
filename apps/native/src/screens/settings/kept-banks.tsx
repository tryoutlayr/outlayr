import * as Cause from "effect/Cause";
import { useNavigation } from "expo-router";
import { useState } from "react";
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
import { notifyFailure } from "@/lib/notify";
import { useHaptics } from "@/lib/use-haptics";
import { SILENT } from "@/state/atom-command";
import { deleteKeptBankCommand } from "@/state/banking-commands";
import { useAtomAction } from "@/state/use-atom-action";
import { EASE_OUT } from "@/theme/motion";
import { useColors } from "@/theme/use-colors";

const LEAVE = FadeOut.duration(160);
const CLOSE_UP = LinearTransition.duration(220).easing(EASE_OUT);

interface KeptBanksProps {
    accounts: readonly KeptBankAccount[];
    remove?: typeof deleteKeptBankCommand;
    title?: string;
}

/** The accounts whose records stay after the plan ended, until when, and the way to delete them now. */
export function KeptBanks({ accounts, remove = deleteKeptBankCommand, title }: KeptBanksProps) {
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
    if (!mixed) {
        footer = date ? t("settings.banks.kept.footer", { date }) : t("settings.banks.kept.footerBack");
    }

    return (
        <Animated.View className={title ? "pt-2.5" : "pt-5"} exiting={LEAVE}>
            <SettingsCard footer={footer} title={title}>
                {rows.map((row) => (
                    <Animated.View exiting={LEAVE} key={row.account.id} layout={CLOSE_UP}>
                        <KeptRow account={row.account} date={mixed ? row.date : null} remove={remove} />
                    </Animated.View>
                ))}
            </SettingsCard>
        </Animated.View>
    );
}

function KeptRow({
    account,
    date,
    remove,
}: {
    account: KeptBankAccount;
    date: string | null;
    remove: typeof deleteKeptBankCommand;
}) {
    const t = useTranslation();
    const navigation = useNavigation();
    const colors = useColors();
    const haptics = useHaptics();
    const largeText = useAccessibilityTextSize();
    const [deletion, setDeletion] = useState<"deleting" | "refused" | null>(null);
    const deleting = deletion === "deleting";
    const slow = useLongWait(deleting);
    const title = keptAccountTitle(account);

    const refuse = () => {
        const failure = t("settings.banks.kept.failed");
        setDeletion("refused");
        haptics("error");
        if (navigation.isFocused()) {
            AccessibilityInfo.announceForAccessibility(failure);
        } else {
            notifyFailure({ body: failure, title });
        }
    };
    const deleteRecords = useAtomAction(
        remove,
        {
            onFailure: (cause) => {
                console.warn("[outlayr] kept bank delete failed", Cause.pretty(cause));
                refuse();
            },
            // Still deleting until the overview drops the account, which takes this row with it.
            onSuccess: (deleted) => {
                if (deleted) {
                    haptics("success");
                } else {
                    refuse();
                }
            },
        },
        SILENT
    );

    const confirm = () =>
        Alert.alert(t("settings.banks.kept.confirmTitle", { account: title }), t("settings.banks.kept.confirmBody"), [
            { style: "cancel", text: t("common.cancel") },
            {
                onPress: () => {
                    setDeletion("deleting");
                    deleteRecords({ id: account.id });
                },
                style: "destructive",
                text: t("common.delete"),
            },
        ]);

    const action = (
        <Pressable
            accessibilityLabel={t("settings.banks.kept.deleteLabel", { account: title })}
            accessibilityRole="button"
            accessibilityState={{ busy: deleting, disabled: deleting }}
            className={cn("min-h-11 justify-center active:opacity-60", largeText ? undefined : "shrink")}
            disabled={deleting}
            hitSlop={8}
            onPress={confirm}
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
    const refused = deletion === "refused";
    const until = date === null ? undefined : t("settings.banks.kept.until", { date });

    return (
        <RowShell
            attention={refused}
            // Beside its logo, text this large would leave the action no room.
            below={largeText ? action : undefined}
            detail={refused ? t("settings.banks.kept.failed") : until}
            leading={<BankLogo institution={account.institution} size={CONNECTION_ROW_LOGO} />}
            title={title}
        >
            {largeText ? null : action}
        </RowShell>
    );
}
