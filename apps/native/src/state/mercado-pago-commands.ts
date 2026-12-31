import * as Effect from "effect/Effect";

import { connectMercadoPago, disconnectMercadoPago } from "@/lib/mercado-pago-link";

import { createCommand } from "./atom-command";

export const connectMercadoPagoCommand = createCommand({
    execute: () => Effect.promise(() => connectMercadoPago()),
    label: "mercadopago:connect",
});

export const disconnectMercadoPagoCommand = createCommand({
    execute: () => disconnectMercadoPago(),
    label: "mercadopago:disconnect",
});
