import { Platform } from "react-native";

import { useMeta } from "@/data/app-meta";
import { useWalletState } from "@/data/use-wallet-state";
import type { Database } from "@/db/client";
import { autologOnFrom } from "@/lib/pro-setup-reminder-sync";
import { usePurchaseListener } from "@/lib/use-purchase-listener";

export function useAutologOn(db: Database): boolean {
    const { lastEntry, lastRunAt } = useWalletState(db);
    const notificationTexts = useMeta(db, "notificationTexts");
    const [listener] = usePurchaseListener();
    return autologOnFrom({
        android: Platform.OS === "android",
        lastEntry,
        lastRunAt,
        listener: listener.enabled && listener.allowed.size > 0,
        notificationTexts,
    });
}
