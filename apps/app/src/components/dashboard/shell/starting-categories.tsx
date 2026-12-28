import { useOnMount } from "@outlayr/shared/lifecycle";
import { useDbClient } from "@tanstack/react-db";

import { usePresetLabel } from "@/components/dashboard/settings/categories/preset-label";
import { restoreStartingCategories } from "@/lib/starting-categories";

export function StartingCategories() {
    const db = useDbClient();
    const labelOf = usePresetLabel();
    useOnMount(() => {
        // A refused push leaves the ledger as it was, and the next load asks again.
        restoreStartingCategories(db, labelOf).catch(() => undefined);
    });
    return null;
}
