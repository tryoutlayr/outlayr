import { useRouter } from "expo-router";
import type { ReactNode } from "react";
import Animated, { FadeIn, FadeOut, LayoutAnimationConfig } from "react-native-reanimated";

import { LinkRow, ToggleRow } from "@/components/list/list-row";
import { AccountRow } from "@/components/settings/account-row";
import { AreaPicture } from "@/components/settings/area-header";
import { AreaPage } from "@/components/settings/area-page";
import { SettingsCard } from "@/components/settings/settings-card";
import { Text } from "@/components/text";
import { useDisplaySettings } from "@/contexts/display-settings-context";
import { useDatabase } from "@/contexts/local-data-context";
import { usePhotosWaiting, useSyncStatus } from "@/data/use-sync-status";
import type { SyncStatus } from "@/data/use-sync-status";
import { formatDayTitle, formatTime } from "@/domain/dates";
import { syncHeadline, syncLimitTrigger, syncPresentation } from "@/domain/sync-status";
import type { EffectiveCapabilityStatus } from "@/domain/sync-status";
import { useLongWait } from "@/hooks/use-long-wait";
import { useOpenPaywall } from "@/hooks/use-pro-gate";
import { useSyncSwitch } from "@/hooks/use-sync-switch";
import { useLanguage, useTranslation } from "@/i18n/context";
import { useSyncPass } from "@/lib/sync-pass";
import { DISSOLVE_MS, EASE_DISSOLVE } from "@/theme/motion";

const STATUS_IN = FadeIn.duration(DISSOLVE_MS).easing(EASE_DISSOLVE);
const STATUS_OUT = FadeOut.duration(DISSOLVE_MS).easing(EASE_DISSOLVE);

export function Sync() {
    const db = useDatabase();
    const { busy, kind, owned, toggle } = useSyncSwitch(db);
    const status = useSyncStatus(db);
    const pass = useSyncPass();
    const caughtUp = owned && status.enabled && status.pending === 0 && !pass.running && pass.outcome === "synced";
    const photosWaiting = usePhotosWaiting(db, caughtUp);
    return (
        <SyncView
            accountRow={<AccountRow />}
            busy={busy}
            everythingSynced={caughtUp && !photosWaiting}
            kind={kind}
            onToggle={toggle}
            owned={owned}
            status={status}
        />
    );
}

export interface SyncViewProps {
    accountRow: ReactNode;
    busy: boolean;
    /** The last pass sent and received everything, photos included. */
    everythingSynced: boolean;
    kind: EffectiveCapabilityStatus["kind"];
    onToggle: (next: boolean) => void;
    owned: boolean;
    status: SyncStatus;
}

export function SyncView({ accountRow, busy, everythingSynced, kind, onToggle, owned, status }: SyncViewProps) {
    const t = useTranslation();
    const router = useRouter();
    const openPaywall = useOpenPaywall();
    const { language } = useLanguage();
    const { use24Hour } = useDisplaySettings().state;
    const slow = useLongWait(busy);
    const { enabled, heldByLimit, pending, signedOut, syncedAt } = status;
    const presentation = syncPresentation(kind, { enabled, limit: heldByLimit, signedOut });
    const headline = syncHeadline(presentation, {
        enabled,
        everythingSynced,
        heldByLimit: heldByLimit !== null,
        pending,
        signedOut,
        syncedAt,
    });

    return (
        <AreaPage
            area="account"
            header={
                <AreaPicture
                    caption={t("settings.sync.eyebrow")}
                    title={t(headline.key, { count: headline.count ?? 0 })}
                />
            }
            title={t("settings.sync.navTitle")}
        >
            <Text className="text-foreground text-caption px-1 pt-1 pb-3">
                {t(presentation.detail, { count: presentation.count ?? 0 })}
            </Text>

            <SettingsCard footer={owned ? t("settings.sync.footer") : undefined} title={t("settings.sync.section")}>
                {enabled && signedOut ? (
                    <LinkRow
                        icon="UserCircle"
                        onPress={() => router.push("/settings/account")}
                        tint="teal"
                        title={t("settings.sync.signInAgain")}
                    />
                ) : (
                    accountRow
                )}
                {owned ? (
                    <ToggleRow
                        icon="Cloud"
                        onValueChange={onToggle}
                        tint="blue"
                        title={t("settings.sync.toggle")}
                        value={enabled}
                    />
                ) : null}
                {heldByLimit !== null && presentation.title === "settings.sync.overLimit" ? (
                    <LinkRow
                        icon="Star"
                        onPress={() => openPaywall(syncLimitTrigger(heldByLimit))}
                        tint="stone"
                        title={t("settings.sync.overLimit.cta")}
                    />
                ) : null}
            </SettingsCard>

            {slow ? <Text className="text-footnote text-muted px-1 pb-2.5">{t("settings.sync.working")}</Text> : null}

            {/* The card arrives with the switch, not with the page. */}
            <LayoutAnimationConfig skipEntering>
                {kind === "active" || (enabled && signedOut) ? (
                    <Animated.View entering={STATUS_IN} exiting={STATUS_OUT}>
                        <SettingsCard title={t("settings.sync.statusSection")}>
                            <LinkRow icon="CloudUpload" title={t("settings.sync.waiting")} value={String(pending)} />
                            <LinkRow
                                icon="Calendar03"
                                title={t("settings.sync.lastSynced")}
                                value={
                                    syncedAt === null
                                        ? t("settings.sync.neverSynced")
                                        : `${formatDayTitle(syncedAt, undefined, language)}, ${formatTime(syncedAt, use24Hour, language)}`
                                }
                            />
                        </SettingsCard>
                    </Animated.View>
                ) : null}
            </LayoutAnimationConfig>
        </AreaPage>
    );
}
