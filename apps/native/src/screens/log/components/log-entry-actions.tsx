import FlashIcon from "@hugeicons-pro/core-stroke-rounded/FlashIcon";
import { Platform, View } from "react-native";

import { ActionRows } from "@/components/action-rows";
import { useDatabase } from "@/contexts/local-data-context";
import { useMeta } from "@/data/app-meta";
import type { Database } from "@/db/client";
import { firstPullPending } from "@/domain/ledger-adoption";
import { useAutologOn } from "@/hooks/use-autolog-on";
import { useEntryActions } from "@/hooks/use-entry-actions";
import { useFreeSyncWaiting } from "@/hooks/use-free-sync-sheet-due";
import { useTranslation } from "@/i18n/context";
import { useAuthSession } from "@/lib/auth-session";
import { purchaseListener } from "@/lib/purchase-listener";

function useFirstPullPending(db: Database): boolean {
    const { accountId, gate } = useAuthSession();
    const adoptedAccount = useMeta(db, "ledgerAdoption");
    const syncEnabled = useMeta(db, "syncEnabled");
    const syncedAt = useMeta(db, "syncedAt");
    const waitingForOptIn = useFreeSyncWaiting();
    const madeHere = useMeta(db, "profileMadeHere");
    return firstPullPending({
        adopted: accountId !== null && adoptedAccount === accountId,
        madeHere,
        restoring: gate === "restoring",
        signedIn: gate === "signed-in",
        syncEnabled,
        syncedAt,
        waitingForOptIn,
    });
}

export function LogEntryActions({ first }: { first: boolean }) {
    const t = useTranslation();
    const { type, dictate, scan, importData, full, setUpAutoLog } = useEntryActions("log");
    const db = useDatabase();
    const syncing = useFirstPullPending(db);
    const enabled = useAutologOn(db);
    const supported = Platform.OS === "ios" || (Platform.OS === "android" && purchaseListener !== null);
    if (syncing) {
        return null;
    }
    const canSetUp = supported && !enabled && !full;
    const autoLog = canSetUp
        ? {
              icon: FlashIcon,
              label: t("log.empty.autoLog"),
              onPress: setUpAutoLog,
              testID: "entry-auto-log",
          }
        : null;
    return (
        <View className={first ? "gap-6 pt-2.5" : "pt-6"}>
            {first ? <ActionRows plain title={t("log.start.title")} rows={[type, dictate, scan]} /> : null}
            <ActionRows plain title={t("log.start.more")} rows={[autoLog, importData]} />
        </View>
    );
}
