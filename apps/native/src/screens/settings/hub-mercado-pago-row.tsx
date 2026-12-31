import { useRouter } from "expo-router";

import { MercadoPagoMark } from "@/components/mercado-pago-mark";
import { useDisplaySettings } from "@/contexts/display-settings-context";
import { formatTime } from "@/domain/dates";
import { useMercadoPagoState } from "@/hooks/use-mercado-pago";
import { useLanguage, useTranslation } from "@/i18n/context";

import type { HubAutologRow } from "./hub-autolog-rows";

export function useMercadoPagoRow(): HubAutologRow | null {
    const router = useRouter();
    const t = useTranslation();
    const { language } = useLanguage();
    const { use24Hour } = useDisplaySettings().state;
    const result = useMercadoPagoState();
    if (result.kind !== "ready") {
        return null;
    }
    const { state } = result;
    const { link } = state;
    if (!state.available && link === null) {
        return null;
    }

    let detail: string | undefined;
    let value: string | undefined;
    let valueTone: "danger" | undefined;
    if (link === null) {
        detail = t("settings.mercadoPago.hub.imports");
    } else if (link.status === "reconnect") {
        detail = t("settings.mercadoPago.hub.expired");
        value = t("settings.mercadoPago.reconnect");
        valueTone = "danger";
    } else if (link.status === "importing") {
        detail = t("settings.mercadoPago.hub.importing");
        value = t("settings.hub.connected");
    } else {
        detail =
            link.syncedAt === null
                ? undefined
                : t("settings.mercadoPago.hub.lastSync", {
                      // Kept whole, so a narrow row never breaks inside "a. m.".
                      time: formatTime(new Date(link.syncedAt), use24Hour, language).replaceAll(" ", "\u00A0"),
                  });
        value = t("settings.hub.connected");
    }

    return {
        key: "mercado-pago",
        on: link !== null,
        props: {
            detail,
            leading: <MercadoPagoMark size={24} />,
            onPress: () => router.push("/settings/integrations/mercado-pago"),
            title: t("settings.mercadoPago.title"),
            value,
            valueTone,
        },
    };
}
