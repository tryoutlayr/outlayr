import * as Cause from "effect/Cause";
import { useState } from "react";

import { useDatabase } from "@/contexts/local-data-context";
import { useTranslation } from "@/i18n/context";
import { useAuthSession } from "@/lib/auth-session";
import { notifyFailure } from "@/lib/notify";
import { switchProfileCommand } from "@/state/profiles-commands";
import { useAtomAction } from "@/state/use-atom-action";

/** For a screen that only works in Personal. The switch reloads the app, so only a failure clears `switching`. */
export function useOpenPersonal() {
    const t = useTranslation();
    const db = useDatabase();
    const { accountId } = useAuthSession();
    const [switching, setSwitching] = useState(false);
    const switchProfile = useAtomAction(switchProfileCommand, {
        onFailure: (cause) => {
            setSwitching(false);
            console.warn("[outlayr] profile switch failed", Cause.pretty(cause));
            notifyFailure({ title: t("profiles.error.switchFailed") });
        },
    });
    return {
        openPersonal: () => {
            setSwitching(true);
            switchProfile({ accountId, from: db, profileId: undefined });
        },
        switching,
    };
}
