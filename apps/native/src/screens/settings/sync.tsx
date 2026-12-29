import { useRouter } from "expo-router";
import { View } from "react-native";

import { LinkRow, SettingsSection, ToggleRow } from "@/components/list/list-row";
import { MonoLabel } from "@/components/mono-label";
import { AccountRow } from "@/components/settings/account-row";
import { SettingsScreen } from "@/components/settings/settings-screen";
import { Text } from "@/components/text";
import { useDisplaySettings } from "@/contexts/display-settings-context";
import { useDatabase } from "@/contexts/local-data-context";
import { useSyncStatus } from "@/data/use-sync-status";
import { formatDayHeader, formatTime } from "@/domain/dates";
import { syncLimitTrigger, syncPresentation } from "@/domain/sync-status";
import { useOpenPaywall } from "@/hooks/use-pro-gate";
import { useSyncSwitch } from "@/hooks/use-sync-switch";
import { useLanguage, useTranslation } from "@/i18n/context";

export function Sync() {
    const db = useDatabase();
    const t = useTranslation();
    const router = useRouter();
    const openPaywall = useOpenPaywall();
    const { language } = useLanguage();
    const { busy, enabled, kind, owned, toggle } = useSyncSwitch(db);
    const { heldByLimit, pending, signedOut, syncedAt } = useSyncStatus(db);
    const { use24Hour } = useDisplaySettings().state;
    const presentation = syncPresentation(kind, { enabled, limit: heldByLimit, signedOut });

    return (
        <SettingsScreen>
            <View className="gap-1.5 pt-6">
                <MonoLabel>{t("settings.sync.eyebrow")}</MonoLabel>
                <Text className="font-sans-semibold text-foreground text-title">{t(presentation.title)}</Text>
                <Text className="text-muted text-subtitle pt-1 leading-snug">
                    {t(presentation.detail, { count: presentation.count ?? 0 })}
                </Text>
            </View>

            <SettingsSection footer={owned ? t("settings.sync.footer") : undefined} title={t("settings.sync.section")}>
                {enabled && signedOut ? (
                    <LinkRow
                        icon="UserCircle"
                        onPress={() => router.push("/settings/account")}
                        title={t("settings.sync.signInAgain")}
                    />
                ) : (
                    <AccountRow />
                )}
                {owned ? (
                    <ToggleRow icon="Cloud" onValueChange={toggle} title={t("settings.sync.toggle")} value={enabled} />
                ) : null}
                {heldByLimit !== null && presentation.title === "settings.sync.overLimit" ? (
                    <LinkRow
                        icon="Sparkles"
                        onPress={() => openPaywall(syncLimitTrigger(heldByLimit))}
                        title={t("settings.sync.overLimit.cta")}
                    />
                ) : null}
            </SettingsSection>

            {busy ? <Text className="text-muted text-subtitle pt-2">{t("settings.sync.working")}</Text> : null}

            {kind === "active" || (enabled && signedOut) ? (
                <SettingsSection title={t("settings.sync.statusSection")}>
                    <LinkRow icon="Cloud" title={t("settings.sync.waiting")} value={String(pending)} />
                    <LinkRow
                        icon="CalendarClock"
                        title={t("settings.sync.lastSynced")}
                        value={
                            syncedAt == null
                                ? t("settings.sync.neverSynced")
                                : `${formatDayHeader(syncedAt, undefined, language)} ${formatTime(syncedAt, use24Hour, language)}`
                        }
                    />
                </SettingsSection>
            ) : null}
        </SettingsScreen>
    );
}
