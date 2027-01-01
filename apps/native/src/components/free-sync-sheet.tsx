import { useAtomValue } from "@effect/atom-react/Hooks";
import * as Cause from "effect/Cause";
import { useSegments } from "expo-router";
import { Button } from "panelui-native/components/button";
import { View } from "react-native";

import { useAppLockOpen } from "@/components/app-lock-gate";
import { useAuthCovered } from "@/components/auth-cover";
import { PromptSheet } from "@/components/prompt-sheet";
import { Text } from "@/components/text";
import { useUpdateWaiting } from "@/components/update-sheet";
import { useDatabase } from "@/contexts/local-data-context";
import { useMeta } from "@/data/app-meta";
import { pendingNotices, policyNoticeDue } from "@/domain/policy-notice";
import { useFreeSyncSheetDue } from "@/hooks/use-free-sync-sheet-due";
import { useTranslation } from "@/i18n/context";
import { useAuthSession } from "@/lib/auth-session";
import { policyNoticesAtom } from "@/lib/policy-notices";
import { SILENT } from "@/state/atom-command";
import { useScreenTurn } from "@/state/screen-turn";
import { markFreeSyncSheetSeenCommand, optInFreeSyncCommand } from "@/state/sync-commands";
import { useAtomAction } from "@/state/use-atom-action";

const failure = (message: string) => (cause: Cause.Cause<unknown>) => console.error(message, Cause.squash(cause));

/** Asks a free account on an EEA or UK device to opt into syncing, once. */
export function FreeSyncSheet() {
    const db = useDatabase();
    const onTabs = useSegments()[0] === "(tabs)";
    const lockOpen = useAppLockOpen();
    const covered = useAuthCovered();
    const updateDue = useUpdateWaiting();
    const notices = useAtomValue(policyNoticesAtom);
    const privacySeen = useMeta(db, "privacyNoticeSeen");
    const termsSeen = useMeta(db, "termsNoticeSeen");
    const pending = pendingNotices(notices, { privacy: privacySeen, terms: termsSeen });
    const noticeDue = policyNoticeDue({ covered, hasPending: pending.length > 0, lockOpen, onTabs, updateDue });
    const freeSyncDue = useFreeSyncSheetDue();
    const { accountId } = useAuthSession();

    const optIn = useAtomAction(
        optInFreeSyncCommand,
        { onFailure: failure("[outlayr] turning on free sync failed") },
        SILENT
    );
    const markSeen = useAtomAction(
        markFreeSyncSheetSeenCommand,
        { onFailure: failure("[outlayr] saving the free sync sheet failed") },
        SILENT
    );

    // Same guard as the policy notice: one sheet at a time, on the tabs, with nothing else taking the screen.
    const due = freeSyncDue && onTabs && lockOpen && !covered && !updateDue && !noticeDue;
    const open = useScreenTurn("free-sync", due);

    return <FreeSyncSheetView onSeen={() => markSeen({ db })} onTurnOn={() => optIn({ accountId, db })} open={open} />;
}

export function FreeSyncSheetView({
    open,
    onTurnOn,
    onSeen,
}: {
    readonly onSeen: () => void;
    readonly onTurnOn: () => void;
    readonly open: boolean;
}) {
    const t = useTranslation();

    return (
        <PromptSheet onDismiss={onSeen} open={open}>
            <View className="pb-4">
                <Text accessibilityRole="header" className="text-foreground font-sans-semibold text-title">
                    {t("settings.sync.freeSheet.title")}
                </Text>
            </View>
            <Text className="text-muted text-subtitle pb-5 leading-snug">{t("settings.sync.freeSheet.body")}</Text>
            <Button className="rounded-full" fullWidth onPress={onTurnOn} size="md" variant="primary">
                {t("settings.sync.freeSheet.turnOn")}
            </Button>
            <Button className="mt-2.5 rounded-full" fullWidth onPress={onSeen} size="md" variant="ghost">
                {t("settings.sync.freeSheet.notNow")}
            </Button>
        </PromptSheet>
    );
}
