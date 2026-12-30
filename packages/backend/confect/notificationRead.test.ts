/// <reference types="vite/client" />

import { fakeModel } from "@outlayr/ai/testing";
import { convexTest } from "convex-test";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";

import { api } from "../convex/_generated/api";
import schema from "../convex/schema";
import { runEdge } from "./lib/runEdge";
import { cleanRead, readNotification } from "./notificationRead";
import { authenticatedAs, modules, seedAuthUser } from "./test.helpers";

afterEach(() => {
    vi.unstubAllEnvs();
});

const mockModel = (text: string) => fakeModel([{ text }]).model;

const SITEGROUND =
    "Your transaction was successful\nYour SiteGround transaction in the amount of USD 22.99 on Nov 02 2026, 20:44 CST was approved on the card ending with 7909.";

describe("notificationRead guards", () => {
    it("never sends the text from a build without the current AI consent", async () => {
        vi.stubEnv("ANTHROPIC_API_KEY", "test-anthropic-key");
        const t = convexTest(schema, modules);
        const identity = await seedAuthUser(t);

        await expect(
            authenticatedAs(t, identity).action(api.notificationRead.read, { text: SITEGROUND })
        ).resolves.toStrictEqual({ read: null, status: "notConfigured" });
    });
});

describe("readNotification", () => {
    it.each([
        ["Compra de Bs. 4.150,50", 4150.5],
        ["Compra con tarjeta por $45.00 en Farmatodo", 45],
        ["Pago con tarjeta: Bs. 1.250,00 en Central Madeirense", 1250],
        ["Purchase on card for $12.50 at Target", 12.5],
        ["Compra aprobada tarjeta USD 20,00 Zara", 20],
        ["Pagaste tu cuota por $50.00", 50],
        ["Sent USD 1,250.75", 1250.75],
        ["Compra por $25.000", 25_000],
        ["Paid KWD 1.250", 1.25],
        ["Virement de 1\u202F234,56 €", 1234.56],
        ["CHF 1’234.50", 1234.5],
    ] as const)("keeps the printed amount in %s", (text, amount) => {
        const read = cleanRead({ amount, currency: null, debt: null, kind: "purchase", merchant: null }, text);
        expect(read.amount).toBe(amount);
    });

    it.each([
        ["KWD", 1.25, 1250],
        ["VES", 1250, 1.25],
    ] as const)("uses %s precision to reject a thousandfold error", (currency, expected, wrong) => {
        const text = `Compra por ${currency} 1.250`;
        const read = { amount: expected, currency, debt: null, kind: "purchase", merchant: null } as const;
        expect(cleanRead(read, text).amount).toBe(expected);
        expect(cleanRead({ ...read, amount: wrong }, text).amount).toBeNull();
    });

    it.each(["Card VISA", "Tarjeta Nro."])("rejects the last four digits after %s", (label) => {
        const read = { amount: 1234, currency: "USD", debt: null, kind: "purchase", merchant: null } as const;
        expect(cleanRead(read, `${label} 1234: Farmatodo $45.00`).amount).toBeNull();
    });

    it.each([1234, 2, 6, 750])("ignores card digits, installment counts and the remaining balance (%s)", (amount) => {
        const text = "Tarjeta 1234: cuota 2 de 6 por $50.00. Saldo disponible: Bs. 750,00";
        const read = { amount, currency: null, debt: null, kind: "purchase", merchant: null } as const;
        expect(cleanRead(read, text).amount).toBeNull();
    });

    it.each([
        "Compra por Bs. 20,00 Saldo disp. Bs. 750,00",
        "Card purchase USD 20.00 approved. USD 750.00 available",
        "Card purchase USD 20.00 approved. USD 750.00 available balance",
        "Card purchase USD 20.00 approved. USD 750.00 available credit.",
    ])("distinguishes the charge from the available balance in %s", (text) => {
        const read = { amount: 20, currency: "VES", debt: null, kind: "purchase", merchant: null } as const;
        expect(cleanRead(read, text).amount).toBe(20);
        expect(cleanRead({ ...read, amount: 750 }, text).amount).toBeNull();
    });

    it.each([7909, 500, 7391])("does not accept a card number, balance or reference as the charge (%s)", (amount) => {
        const text = `${SITEGROUND} Available balance: USD 500.00. Ref: 7391`;
        const read = { amount, currency: "USD", debt: null, kind: "purchase", merchant: null } as const;
        expect(cleanRead(read, text).amount).toBeNull();
        expect(cleanRead({ ...read, amount: 22.99 }, text).amount).toBe(22.99);
    });

    it.each([22, 99, 2299, 32.99, 10_000_000_000_000])(
        "prevents an unsupported amount of %s from overriding the device parser",
        async (amount) => {
            const model = mockModel(
                JSON.stringify({ amount, currency: "USD", kind: "purchase", merchant: "SiteGround" })
            );
            const result = await runEdge(readNotification(model, `${SITEGROUND} Ref: 10000000000000`, "en-US"));
            expect(result.read).toMatchObject({ amount: null, merchant: "SiteGround" });
        }
    );

    it("drops what the model made up: a negative amount, an unknown currency, a blank merchant", async () => {
        const model = mockModel(
            JSON.stringify({ amount: -22.99, currency: "dollars", kind: "purchase", merchant: "   " })
        );

        await expect(runEdge(readNotification(model, SITEGROUND, "en-US"))).resolves.toStrictEqual({
            read: { amount: null, currency: null, debt: null, kind: "purchase", merchant: null },
            status: "ok",
        });
    });

    it("still says a person was paid when their name is unusable", () => {
        const read = { amount: 40, currency: null, debt: null, kind: "purchase", merchant: " ", person: true } as const;
        expect(cleanRead(read, "Pago móvil a Rosa Blanca por 40")).toMatchObject({ merchant: null, person: true });
    });

    it("keeps a clean read and normalizes the currency code", async () => {
        const model = mockModel(
            JSON.stringify({ amount: 22.99, currency: "usd", kind: "purchase", merchant: " SiteGround " })
        );

        await expect(runEdge(readNotification(model, SITEGROUND, undefined))).resolves.toStrictEqual({
            read: { amount: 22.99, currency: "USD", debt: null, kind: "purchase", merchant: "SiteGround" },
            status: "ok",
        });
    });

    it("keeps a debt only with its verb, and drops an installment count that cannot be", async () => {
        const cuota = mockModel(
            JSON.stringify({
                amount: 15,
                currency: null,
                debt: { installment: { number: 2, of: 1 }, verb: "paidBack" },
                kind: "debt",
                merchant: null,
            })
        );
        const bare = mockModel(
            JSON.stringify({ amount: 30, currency: null, debt: null, kind: "debt", merchant: null })
        );

        await expect(runEdge(readNotification(cuota, "Pagaste la cuota 2 de $15", "es-VE"))).resolves.toMatchObject({
            read: { debt: { installment: { number: 2, of: null }, verb: "paidBack" }, kind: "debt" },
        });
        await expect(runEdge(readNotification(bare, "Me debes $30", "es-VE"))).resolves.toMatchObject({
            read: { debt: null, kind: "other" },
        });
    });

    it("reports invalidResponse when the model answers outside the shape", async () => {
        const model = mockModel(JSON.stringify({ kind: "maybe" }));

        await expect(runEdge(readNotification(model, SITEGROUND, undefined))).resolves.toStrictEqual({
            read: null,
            status: "invalidResponse",
        });
    });
});
