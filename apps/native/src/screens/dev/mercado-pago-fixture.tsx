import * as Schema from "effect/Schema";
import { useLocalSearchParams } from "expo-router";
import { useState } from "react";

import type { MercadoPagoEntry, MercadoPagoLink } from "@/hooks/use-mercado-pago";
import type { TranslationKey } from "@/i18n/catalog";
import { MercadoPagoFailureReason } from "@/lib/mercado-pago-link";
import {
    MercadoPagoFrame,
    MercadoPagoLinked,
    MercadoPagoOffer,
    MercadoPagoUnreadable,
} from "@/screens/settings/mercado-pago-view";
import type { MercadoPagoConnect } from "@/screens/settings/mercado-pago-view";

const HOUR = 3_600_000;
const NOW = Date.now();

const RECENT = [
    { amount: 6700, at: 0.2, id: "cafe", income: false, kind: "qr", name: "Café El Patio" },
    { amount: 40_000, at: 24, id: "maria", income: true, kind: "received", name: "María Pérez" },
    { amount: 32_500, at: 25, id: "mercado", income: false, kind: "card", name: "Mercado Central" },
    { amount: 8900.5, at: 72, id: "refund", income: true, kind: "refund", name: "Librería y Papelería del Centro" },
    { amount: 1200, at: 96, id: "unnamed", income: false, kind: "other", name: "" },
] as const satisfies readonly (Pick<MercadoPagoEntry, "amount" | "id" | "income" | "kind" | "name"> & { at: number })[];

const LINK = {
    account: { email: "vale@example.com", name: "Valentina Rojas" },
    imported: 23,
    recent: RECENT.map(({ at, ...entry }) => ({ ...entry, currency: "ARS", date: NOW - at * HOUR })),
    status: "active",
    syncedAt: NOW - 0.2 * HOUR,
} as const satisfies MercadoPagoLink;

const isGate = Schema.is(Schema.Literals(["personal", "pro", "sync"]));
const isReason = Schema.is(MercadoPagoFailureReason);

type Params = Partial<Record<"failure" | "gate" | "show", string>>;

/**
 * The Mercado Pago sheet in any state, with no server behind it:
 * `?show=<offer|importing|linked|expired|unreadable>&gate=<personal|pro|sync>&failure=<reason>`. Connecting and
 * disconnecting stay busy.
 */
export default function MercadoPagoFixture() {
    return (
        <MercadoPagoFrame>
            <State />
        </MercadoPagoFrame>
    );
}

function State() {
    const { failure, gate, show } = useLocalSearchParams<Params>();
    const [busy, setBusy] = useState<"connect" | "disconnect" | null>(null);
    const failed: TranslationKey | null = isReason(failure) ? `settings.mercadoPago.error.${failure}` : null;
    const connect: MercadoPagoConnect = {
        busy: busy === "connect",
        disabled: busy === "connect",
        failure: busy === null ? failed : null,
        gate: isGate(gate) ? gate : null,
        press: () => setBusy("connect"),
    };
    const linked = (link: MercadoPagoLink) => (
        <MercadoPagoLinked
            disconnect={{
                busy: busy === "disconnect",
                failure: busy === null && link.status !== "reconnect" ? failed : null,
                run: () => setBusy("disconnect"),
            }}
            link={link}
            reconnect={connect}
        />
    );
    switch (show) {
        case "expired": {
            return linked({ ...LINK, status: "reconnect" });
        }
        case "importing": {
            return linked({ ...LINK, recent: LINK.recent.slice(0, 3), status: "importing", syncedAt: null });
        }
        case "linked": {
            return linked(LINK);
        }
        case "unreadable": {
            return <MercadoPagoUnreadable />;
        }
        default: {
            return <MercadoPagoOffer connect={connect} />;
        }
    }
}
