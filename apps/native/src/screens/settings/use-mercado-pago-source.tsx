import { ConnectionLogo } from "@/components/settings/connection-logo";
import { useDisplaySettings } from "@/contexts/display-settings-context";
import { formatTime } from "@/domain/dates";
import { useMercadoPagoState } from "@/hooks/use-mercado-pago";
import { useLanguage, useTranslation } from "@/i18n/context";
import { usePageRouter } from "@/navigation/page-router";

import { NO_SOURCE } from "./connections";
import type { ConnectionSource } from "./connections";

export function useMercadoPagoSource(): ConnectionSource {
    const router = usePageRouter();
    const t = useTranslation();
    const { language } = useLanguage();
    const { use24Hour } = useDisplaySettings().state;
    const result = useMercadoPagoState();
    if (result.kind !== "ready") {
        return NO_SOURCE;
    }
    const { available, link } = result.state;
    const title = t("settings.mercadoPago.title");
    const onPress = () => router.push("/settings/integrations/mercado-pago");
    if (link === null) {
        return available
            ? {
                  connections: [],
                  offers: [{ id: "mercado-pago", label: title, logo: <ConnectionLogo id="mercadoPago" />, onPress }],
              }
            : NO_SOURCE;
    }

    let detail: string | undefined;
    if (link.status === "reconnect") {
        detail = t("settings.mercadoPago.hub.expired");
    } else if (link.status === "importing") {
        detail = t("settings.mercadoPago.hub.importing");
    } else if (link.syncedAt !== null) {
        detail = t("settings.mercadoPago.hub.lastSync", {
            // Kept whole, so a narrow row never breaks inside "a. m.".
            time: formatTime(new Date(link.syncedAt), use24Hour, language).replaceAll(" ", "\u00A0"),
        });
    }
    return {
        connections: [
            {
                detail,
                id: "mercado-pago",
                logo: (size) => <ConnectionLogo id="mercadoPago" size={size} />,
                onPress,
                state: link.status === "reconnect" ? "expired" : "active",
                title,
            },
        ],
        offers: [],
    };
}
