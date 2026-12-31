import { useDatabase } from "@/contexts/local-data-context";
import { useSyncStatus } from "@/data/use-sync-status";
import { useProEntitled } from "@/hooks/use-pro-locked";

/** Webhooks need Pro and sync. Without them, what is already set up can only be removed. */
export function useCanManageWebhooks(): boolean {
    const entitled = useProEntitled();
    const syncOn = useSyncStatus(useDatabase()).enabled;
    return entitled && syncOn;
}
