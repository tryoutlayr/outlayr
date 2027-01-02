import type { useRouter as useExpoRouter } from "expo-router";
import { useRouter } from "expo-router";

import { ConnectionLogo } from "@/components/settings/connection-logo";
import type { Database } from "@/db/client";
import { useTranslation } from "@/i18n/context";
import type { TranslateFn } from "@/i18n/context";

import type { Connection, ConnectionOffer } from "./connections";
import { useAssistantSource } from "./use-assistant-source";
import { useBankSource } from "./use-bank-source";
import { useEmailSource } from "./use-email-source";
import { useMercadoPagoSource } from "./use-mercado-pago-source";
import { usePurchaseSource } from "./use-purchase-source";

/** The apps that post entries to the user's own token. Outlayr cannot tell whether one is in use. */
function webhookOffers(router: ReturnType<typeof useExpoRouter>, t: TranslateFn): readonly ConnectionOffer[] {
    const onPress = () => router.push("/settings/integrations/webhooks");
    return [
        { id: "zapier", label: "Zapier", logo: <ConnectionLogo id="zapier" />, onPress },
        { id: "ifttt", label: "IFTTT", logo: <ConnectionLogo id="ifttt" />, onPress },
        { id: "tasker", label: "Tasker", logo: <ConnectionLogo id="tasker" />, onPress },
        { id: "webhooks", label: t("nav.settings.webhooks"), logo: <ConnectionLogo id="webhooks" />, onPress },
    ];
}

export interface Connections {
    /** Banks, mail and other apps the user can still connect. */
    readonly apps: readonly ConnectionOffer[];
    /** Assistants the user can still connect. */
    readonly assistants: readonly ConnectionOffer[];
    /** Everything connected, in the order the page lists it. */
    readonly connected: readonly Connection[];
}

/** Everything that can log for the user or read their ledger, and how each one is doing. */
export function useConnections(db: Database): Connections {
    return useSources(db, true);
}

/** Only what is connected, for a screen that does not offer the rest. */
export function useConnected(db: Database): readonly Connection[] {
    return useSources(db, false).connected;
}

function useSources(db: Database, offered: boolean): Connections {
    const router = useRouter();
    const t = useTranslation();
    const purchases = usePurchaseSource(db);
    const banks = useBankSource(offered);
    const emails = useEmailSource();
    const mercadoPago = useMercadoPagoSource();
    const assistants = useAssistantSource();
    return {
        apps: [
            ...purchases.offers.filter(({ id }) => id === "wallet"),
            ...mercadoPago.offers,
            ...purchases.offers.filter(({ id }) => id !== "wallet"),
            ...emails.offers,
            ...banks.offers,
            ...webhookOffers(router, t),
        ],
        assistants: assistants.offers,
        connected: [purchases, banks, emails, mercadoPago, assistants].flatMap((source) => source.connections),
    };
}
