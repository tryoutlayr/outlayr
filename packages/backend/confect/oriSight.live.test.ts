/// <reference types="vite/client" />

// Opt-in: RUN_LIVE_MODEL_TESTS=1 plus the configured provider's key. SIGHT_DIR holds made-up screenshots named
// after the cases below; the PR that added this describes what each one prints.

import { readFile } from "node:fs/promises";
import path from "node:path";

import { liveModel } from "@outlayr/ai/testing";
import { route } from "@outlayr/model-router/route";
import * as Effect from "effect/Effect";
import { describe, expect, it } from "vite-plus/test";

import { readSight } from "./lib/oriSight";

const model = await liveModel(route({ feature: "receipt_scan" }));
const SIGHT_DIR = process.env.SIGHT_DIR ?? "/tmp/ori-sight";

const context = {
    accounts: ["Banesco", "Binance", "Efectivo"],
    categoryTree: [
        { children: ["Café"], name: "Comida" },
        { children: [], name: "Ocio" },
        { children: [], name: "Tecnología" },
    ],
    currency: "USD",
    language: "es-VE",
    regionCode: "VE",
    today: "2026-09-03",
};

describe.skipIf(model === undefined)("what an image is, live", { timeout: 30_000 }, () => {
    it.concurrent.each([
        [
            "pagomovil",
            {
                accountName: "Banesco",
                amount: 1250.5,
                currency: "VES",
                date: "2026-09-02",
                income: false,
                merchant: "Carlos Pérez",
            },
        ],
        ["zelle", { amount: 85, date: "2026-09-01", income: true, merchant: "Ana Gomez" }],
        ["binance", { accountName: "Binance", amount: 25, currency: "USDT", income: false, merchant: "TiendaMax" }],
        ["receipt", { amount: 8.5, date: "2026-09-03", income: false }],
    ])("%s becomes a draft", async (name, draft) => {
        await expect(look(name)).resolves.toMatchObject({ draft });
    });

    it("files money that arrived as income, not as what the payer bought", async () => {
        await expect(look("zelle")).resolves.not.toMatchObject({ draft: { categoryName: "Ocio" } });
    });

    it.concurrent.each([
        ["cashea", { draft: null, handoff: "installments" }],
        ["balances", { draft: null, miss: "noPurchase" }],
        ["trick", { draft: null, miss: "noPurchase" }],
    ])("%s is not one", async (name, outcome) => {
        await expect(look(name)).resolves.toMatchObject(outcome);
    });
});

async function look(name: string) {
    if (model === undefined) {
        throw new Error("no live model");
    }
    const bytes = await readFile(path.join(SIGHT_DIR, `${name}.jpg`));
    const image = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
    return await Effect.runPromise(readSight(model, image, context));
}
