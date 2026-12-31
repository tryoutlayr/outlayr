import { api } from "@outlayr/backend/convex/_generated/api";
import { useQueries } from "convex/react";
import type { FunctionReturnType } from "convex/server";

import { useAuthSession } from "@/lib/auth-session";
import { cloudRuntime } from "@/lib/cloud-runtime";
import { useCloudAccount } from "@/lib/convex";

export type MercadoPagoState = NonNullable<FunctionReturnType<typeof api.mercadopago.state>>;
export type MercadoPagoLink = NonNullable<MercadoPagoState["link"]>;
export type MercadoPagoEntry = MercadoPagoLink["recent"][number];

export type MercadoPagoStateResult =
    | { readonly kind: "error" }
    | { readonly kind: "loading" }
    | { readonly kind: "signedOut" }
    | { readonly kind: "ready"; readonly state: MercadoPagoState };

const STATE_REQUEST = { state: { args: {}, query: api.mercadopago.state } };
const NO_REQUEST = {};

function useConvexMercadoPagoState(): MercadoPagoStateResult {
    const signedIn = useCloudAccount();
    const { accountId } = useAuthSession();
    const result: MercadoPagoState | null | Error | undefined = useQueries(signedIn ? STATE_REQUEST : NO_REQUEST).state;
    if (!signedIn) {
        return accountId === null ? { kind: "signedOut" } : { kind: "loading" };
    }
    if (result instanceof Error) {
        return { kind: "error" };
    }
    if (result === undefined) {
        return { kind: "loading" };
    }
    if (result === null) {
        return { kind: "signedOut" };
    }
    return { kind: "ready", state: result };
}

// Builds without a cloud runtime mount no Convex provider, and useQueries throws without one even when empty.
export const useMercadoPagoState: () => MercadoPagoStateResult =
    cloudRuntime === null ? () => ({ kind: "signedOut" }) : useConvexMercadoPagoState;
