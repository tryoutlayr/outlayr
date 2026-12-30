import { useRouter } from "expo-router";

import { onOffLabel } from "@/data/settings-core";
import { useBankEmailSetup } from "@/hooks/use-bank-emails";
import { useTranslation } from "@/i18n/context";

import type { HubAutologRow } from "./hub-autolog-rows";

export function useEmailsRow(): HubAutologRow | null {
    const router = useRouter();
    const t = useTranslation();
    const setup = useBankEmailSetup();
    // Only an account the server opened the feature to may see it, so nothing shows until the server has said so.
    if (["error", "loading", "signedOut", "unavailable"].includes(setup.kind)) {
        return null;
    }
    const on = setup.kind === "on" && setup.paused === null;
    return {
        key: "emails",
        on,
        props: {
            detail: on ? undefined : t("settings.bankEmails.hub.detail"),
            icon: "Mail01",
            onPress: () => router.push("/settings/integrations/emails"),
            title: t("nav.settings.bankEmails"),
            value: setup.kind === "notPro" ? "Pro" : t(onOffLabel(on)),
        },
    };
}
