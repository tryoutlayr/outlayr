import { useAtomValue } from "@effect/atom-react/Hooks";
import * as Cause from "effect/Cause";
import { useFocusEffect } from "expo-router";

import { useMeta } from "@/data/app-meta";
import type { Database } from "@/db/client";
import { useAppActive } from "@/lib/app-state";
import { SILENT } from "@/state/atom-command";
import { appAtomRegistry } from "@/state/atom-registry";
import { askForReviewIfPendingCommand } from "@/state/review-commands";
import { fireAtomCommand } from "@/state/use-atom-action";
import { activeTourAtom } from "@/tour/tour-state";
import { useTourBlocked } from "@/tour/use-tour-blocked";

const ENTRY_SETTLE_MS = 2000;

const askSoon = (db: Database) => {
    const timer = setTimeout(() => {
        fireAtomCommand(
            appAtomRegistry,
            askForReviewIfPendingCommand,
            db,
            { onFailure: (cause) => console.warn("[outlayr] review ask failed", Cause.squash(cause)) },
            SILENT
        );
    }, ENTRY_SETTLE_MS);
    return () => clearTimeout(timer);
};

export function useReviewAsk(db: Database): void {
    const pending = useMeta(db, "reviewPending");
    const blocked = useTourBlocked();
    // An ask that lands while the app is inactive stays pending, and coming back does not refocus the Log.
    const active = useAppActive();
    const touring = useAtomValue(activeTourAtom);
    const ready = pending && active && !blocked && !touring;

    useFocusEffect(() => (ready ? askSoon(db) : undefined));
}
