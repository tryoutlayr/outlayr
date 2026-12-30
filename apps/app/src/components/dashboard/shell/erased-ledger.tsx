import { useMirror } from "@outlayr/shared/lifecycle";
import { useDbClient } from "@tanstack/react-db";
import { useIntlayer } from "react-intlayer";

import { usePresetLabel } from "@/components/dashboard/settings/categories/preset-label";
import { followErasure } from "@/lib/erasure";

export function ErasedLedger({ at, isNews, userId }: { at: number; isNews: boolean; userId: string }) {
    const db = useDbClient();
    const categoryLabel = usePresetLabel();
    const { erased } = useIntlayer("profiles");
    useMirror([at], () => {
        // It stops only for someone else's session, whose page starts over by itself. The next load asks again.
        followErasure(at, isNews, { categoryLabel, db, profileName: erased.value, userId }).catch(() => undefined);
    });
    return null;
}
