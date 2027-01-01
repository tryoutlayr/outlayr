import { useAtomValue } from "@effect/atom-react/Hooks";

import { useAppLockOpen } from "@/components/app-lock-gate";
import { useAuthCovered } from "@/components/auth-cover";
import { useUpdateWaiting } from "@/components/update-sheet";
import { useDatabase } from "@/contexts/local-data-context";
import { useMeta } from "@/data/app-meta";
import { pendingNotices } from "@/domain/policy-notice";
import { policyNoticesAtom } from "@/lib/policy-notices";

/** The lock and the restoring cover leave the tab focused underneath, and a Modal over them would take their taps. */
export function useTabsCovered(): boolean {
    const lockOpen = useAppLockOpen();
    const covered = useAuthCovered();
    return !lockOpen || covered;
}

/** A tour may not start. One already running only closes for a cover: the launch sheets wait for it to end. */
export function useTourBlocked(): boolean {
    const db = useDatabase();
    const covered = useTabsCovered();
    const updateDue = useUpdateWaiting();
    const notices = useAtomValue(policyNoticesAtom);
    const privacySeen = useMeta(db, "privacyNoticeSeen");
    const termsSeen = useMeta(db, "termsNoticeSeen");
    const noticeDue = pendingNotices(notices, { privacy: privacySeen, terms: termsSeen }).length > 0;
    return covered || updateDue || noticeDue;
}
