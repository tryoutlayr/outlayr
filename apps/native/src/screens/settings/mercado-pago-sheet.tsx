import { useState } from "react";

import { useDatabase } from "@/contexts/local-data-context";
import { useSyncStatus } from "@/data/use-sync-status";
import type { MercadoPagoLink } from "@/hooks/use-mercado-pago";
import { useMercadoPagoState } from "@/hooks/use-mercado-pago";
import { useOpenPersonal } from "@/hooks/use-open-personal";
import { useOpenPaywall } from "@/hooks/use-pro-gate";
import type { TranslationKey } from "@/i18n/catalog";
import { activeProfileId } from "@/lib/active-profile";
import type { MercadoPagoFailureReason } from "@/lib/mercado-pago-link";
import { useHaptics } from "@/lib/use-haptics";
import { usePageRouter } from "@/navigation/page-router";
import { SILENT } from "@/state/atom-command";
import { connectMercadoPagoCommand, disconnectMercadoPagoCommand } from "@/state/mercado-pago-commands";
import { useAtomAction } from "@/state/use-atom-action";

import {
    MercadoPagoBody,
    MercadoPagoFrame,
    MercadoPagoLinked,
    MercadoPagoOffer,
    MercadoPagoUnreadable,
} from "./mercado-pago-view";
import type { ConnectGate, MercadoPagoConnect, MercadoPagoDisconnect } from "./mercado-pago-view";

function failureKey(reason: MercadoPagoFailureReason): TranslationKey {
    return `settings.mercadoPago.error.${reason}`;
}

// The server files into the synced Personal ledger. On one that never synced, the import would wait forever.
function useConnectGate(allowed: boolean): ConnectGate | null {
    const syncOn = useSyncStatus(useDatabase()).enabled;
    if (!allowed) {
        return "pro";
    }
    if (activeProfileId() !== undefined) {
        return "personal";
    }
    return syncOn ? null : "sync";
}

function useConnect(allowed: boolean): MercadoPagoConnect {
    const router = usePageRouter();
    const openPaywall = useOpenPaywall();
    const { openPersonal, switching } = useOpenPersonal();
    const gate = useConnectGate(allowed);
    const haptics = useHaptics();
    const [busy, setBusy] = useState(false);
    const [failure, setFailure] = useState<TranslationKey | null>(null);
    const connect = useAtomAction(
        connectMercadoPagoCommand,
        {
            onFailure: () => {
                haptics("error");
                setFailure("settings.mercadoPago.error.failed");
            },
            onSettled: () => setBusy(false),
            onSuccess: (outcome) => {
                if (outcome.kind === "linked") {
                    haptics("success");
                    return;
                }
                if (outcome.kind === "canceled") {
                    return;
                }
                haptics("error");
                setFailure(failureKey(outcome.reason));
                if (outcome.reason === "proRequired") {
                    openPaywall("mercado_pago");
                }
            },
        },
        SILENT
    );
    const press = () => {
        switch (gate) {
            case "pro": {
                openPaywall("mercado_pago");
                return;
            }
            case "personal": {
                openPersonal();
                return;
            }
            case "sync": {
                router.replace("/settings/sync");
                return;
            }
            default: {
                setFailure(null);
                setBusy(true);
                connect(undefined);
            }
        }
    };
    return { busy, disabled: busy || switching, failure, gate, press };
}

function useDisconnect(): MercadoPagoDisconnect {
    const haptics = useHaptics();
    const [busy, setBusy] = useState(false);
    const [failure, setFailure] = useState<TranslationKey | null>(null);
    const disconnect = useAtomAction(
        disconnectMercadoPagoCommand,
        {
            onFailure: () => {
                haptics("error");
                setFailure("settings.mercadoPago.disconnectFailed");
            },
            onSettled: () => setBusy(false),
            onSuccess: (outcome) => {
                if (outcome.kind === "disconnected") {
                    haptics("success");
                    setFailure(null);
                    return;
                }
                haptics("error");
                setFailure(
                    outcome.reason === "failed" ? "settings.mercadoPago.disconnectFailed" : failureKey(outcome.reason)
                );
            },
        },
        SILENT
    );
    const run = () => {
        setFailure(null);
        setBusy(true);
        disconnect(undefined);
    };
    return { busy, failure, run };
}

function Offer({ allowed }: { allowed: boolean }) {
    return <MercadoPagoOffer connect={useConnect(allowed)} />;
}

function Linked({ allowed, link }: { allowed: boolean; link: MercadoPagoLink }) {
    return <MercadoPagoLinked disconnect={useDisconnect()} link={link} reconnect={useConnect(allowed)} />;
}

function Content() {
    const result = useMercadoPagoState();
    if (result.kind === "loading" || result.kind === "signedOut") {
        return <MercadoPagoBody />;
    }
    if (result.kind === "error") {
        return <MercadoPagoUnreadable />;
    }
    const { allowed, link } = result.state;
    return link === null ? <Offer allowed={allowed} /> : <Linked allowed={allowed} link={link} />;
}

export function MercadoPagoSheet() {
    return (
        <MercadoPagoFrame>
            <Content />
        </MercadoPagoFrame>
    );
}
