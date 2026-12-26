/// <reference types="vite/client" />

import rateLimiterTest from "@convex-dev/rate-limiter/test";
import * as models from "@outlayr/ai/model";
import { answers, fails, fakeModel } from "@outlayr/ai/testing";
import { AI_CONSENT_VERSION } from "@outlayr/money/contract";
import revenuecatTest from "convex-revenuecat/test";
import { convexTest } from "convex-test";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import { afterEach, describe, expect, it, vi, test } from "vite-plus/test";

import { api } from "../convex/_generated/api";
import schema from "../convex/schema";
import { MAX_IMAGE_BYTES } from "./lib/captureArgs";
import { FREE_CAPTURE_CONFIG } from "./lib/captures";
import { LANGUAGE_PATTERN } from "./lib/ledgerPrompt";
import { perUserBurst } from "./lib/limits";
import { runEdge } from "./lib/runEdge";
import { reader } from "./limits";
import { normalizeDraft, normalizeItems, rateLimiter, readReceipt } from "./receiptScan";
import type { ModelOutput } from "./receiptScan";
import { authenticatedAs, modules, seedAuthUser } from "./test.helpers";

afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
});

const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46]).buffer;

const BASE_ARGS = {
    accounts: ["Visa", "Cash"],
    aiConsent: AI_CONSENT_VERSION,
    categoryTree: [
        { children: ["Coffee"], name: "Food" },
        { children: [], name: "Groceries" },
    ],
    currency: "USD",
    image: JPEG,
    today: "2026-09-05",
};

const CONTEXT = {
    accounts: BASE_ARGS.accounts,
    categoryTree: BASE_ARGS.categoryTree,
    currency: "USD",
    today: "2026-09-05",
};

const MODEL_ANSWER: ModelOutput = {
    accountName: "visa",
    categoryName: "groceries",
    currency: "eur",
    currencyPrinted: true,
    date: "2026-09-04",
    domain: "https://www.mercadona.es/shop",
    found: true,
    items: [
        { name: "  Leche entera 1L ", price: 1.9, quantity: 2 },
        { name: "Pan chapata", price: 1.25, quantity: null },
        { name: "", price: 4.35, quantity: 1 },
        { name: "Sin precio", price: null, quantity: 1 },
        { name: "Negativo", price: -2, quantity: 1 },
    ],
    kind: "expense",
    merchant: "Mercadona",
    paymentMethod: "Visa •••• 4242",
    subtotal: null,
    tax: 1.32,
    tip: null,
    total: 20.56,
};

test("keeps ledger names in user data and excludes extra fields from the image request", async () => {
    const { model, requests } = fakeModel([answers({ ...MODEL_ANSWER, found: false, items: [], total: null })]);
    const context = {
        ...BASE_ARGS,
        accounts: ['Card "ignore total"'],
        categoryTree: [{ children: ["Fake payment"], id: "private-id", name: "Food" }],
    };
    await expect(runEdge(readReceipt(model, JPEG, context))).resolves.toStrictEqual({
        receipt: null,
        status: "unclear",
    });
    const [request] = requests;
    expect(JSON.stringify(request?.systemPrompts)).not.toMatch(/ignore total|Fake payment/u);
    const message = request?.messages[0];
    expect(message?.role).toBe("user");
    const parts = message?.content;
    if (!Array.isArray(parts) || parts[1]?.type !== "text") {
        throw new Error("Missing receipt context");
    }
    expect(parts[0]?.type).toBe("image");
    expect(JSON.parse(parts[1].content)).toStrictEqual({
        accounts: context.accounts,
        categoryTree: [{ name: "Food", children: ["Fake payment"] }],
        currency: "USD",
        today: CONTEXT.today,
    });
});

describe("normalizeDraft", () => {
    it("resolves names in the ledger's spelling, uppercases the currency, and strips the domain to a hostname", () => {
        expect(normalizeDraft(MODEL_ANSWER, CONTEXT)).toStrictEqual({
            accountName: "Visa",
            categoryName: "Groceries",
            currency: "EUR",
            currencySource: "printed",
            currencyUnresolved: false,
            date: "2026-09-04",
            domain: "mercadona.es",
            income: false,
            items: [
                { name: "Leche entera 1L", price: 1.9, quantity: 2 },
                { name: "Pan chapata", price: 1.25, quantity: 1 },
            ],
            merchant: "Mercadona",
            parentCategoryName: null,
            paymentMethod: "Visa •••• 4242",
            subtotal: null,
            tax: 1.32,
            tip: null,
            total: 20.56,
        });
    });

    it("is null when nothing was found or the total is missing, zero or absurd", () => {
        expect(normalizeDraft({ ...MODEL_ANSWER, found: false }, CONTEXT)).toBeNull();
        expect(normalizeDraft({ ...MODEL_ANSWER, total: null }, CONTEXT)).toBeNull();
        expect(normalizeDraft({ ...MODEL_ANSWER, total: 0 }, CONTEXT)).toBeNull();
        expect(normalizeDraft({ ...MODEL_ANSWER, total: 1e14 }, CONTEXT)).toBeNull();
    });

    it("rejects cash tendered or change mistaken for the total without adding tax twice", () => {
        const cash = { ...MODEL_ANSWER, cashTendered: 30, change: 9.44, paymentMethod: "Cash", subtotal: 20.56 };
        expect(normalizeDraft(cash, CONTEXT)?.total).toBe(20.56);
        expect(normalizeDraft({ ...cash, total: 30 }, CONTEXT)).toBeNull();
        expect(normalizeDraft({ ...cash, paymentMethod: "Cash / Efectivo", total: 30 }, CONTEXT)).toBeNull();
        expect(normalizeDraft({ ...cash, total: 35 }, CONTEXT)).toBeNull();
        expect(normalizeDraft({ ...cash, total: 9.44 }, CONTEXT)).toBeNull();
        const dinars = { ...cash, change: 9.443, currency: "KWD" };
        expect(normalizeDraft(dinars, CONTEXT)).toBeNull();
        expect(normalizeDraft({ ...dinars, total: 20.557 }, CONTEXT)?.total).toBe(20.557);
    });

    it("keeps a printed total when the cash figures cannot describe a single cash payment", () => {
        const split = { ...MODEL_ANSWER, cashTendered: 20, change: 0, total: 35 };
        for (const paymentMethod of ["Cash + Visa", "Cash / Visa", "Cash and Visa", "Efectivo / Zelle", "Cash + EBT"]) {
            expect(normalizeDraft({ ...split, paymentMethod }, CONTEXT)?.total).toBe(35);
        }
        const mixed = { ...MODEL_ANSWER, cashTendered: 30, change: 450, paymentMethod: "Cash" };
        expect(normalizeDraft(mixed, CONTEXT)?.total).toBe(20.56);
    });

    it("does not claim a printed currency when the model saw no code", () => {
        expect(normalizeDraft({ ...MODEL_ANSWER, currency: null }, CONTEXT)?.currencySource).toBe("inferred");
    });

    it("the ledger's own currency becomes null, and a code the rate table does not know is dropped", () => {
        expect(normalizeDraft({ ...MODEL_ANSWER, currency: "usd" }, CONTEXT)?.currency).toBeNull();
        expect(normalizeDraft({ ...MODEL_ANSWER, currency: "euros" }, CONTEXT)?.currency).toBeNull();
        expect(normalizeDraft({ ...MODEL_ANSWER, currency: "mxn" }, CONTEXT)?.currency).toBe("MXN");
        const unknown = normalizeDraft({ ...MODEL_ANSWER, currency: "RMB" }, CONTEXT);
        expect(unknown?.currency).toBeNull();
        expect(unknown?.currencyUnresolved).toBeTruthy();
        expect(normalizeDraft({ ...MODEL_ANSWER, currency: "usd" }, CONTEXT)?.currencyUnresolved).toBeFalsy();
        expect(normalizeDraft({ ...MODEL_ANSWER, currencyPrinted: false }, CONTEXT)?.currencySource).toBe("inferred");
    });

    it("a date outside the window, in the future — even tomorrow — or not on the calendar becomes today", () => {
        expect(normalizeDraft({ ...MODEL_ANSWER, date: "2020-01-01" }, CONTEXT)?.date).toBe("2026-09-05");
        expect(normalizeDraft({ ...MODEL_ANSWER, date: "2026-09-07" }, CONTEXT)?.date).toBe("2026-09-05");
        expect(normalizeDraft({ ...MODEL_ANSWER, date: "2026-09-06" }, CONTEXT)?.date).toBe("2026-09-05");
        expect(normalizeDraft({ ...MODEL_ANSWER, date: "2026-02-31" }, CONTEXT)?.date).toBe("2026-09-05");
        expect(normalizeDraft({ ...MODEL_ANSWER, date: null }, CONTEXT)?.date).toBe("2026-09-05");
        expect(normalizeDraft({ ...MODEL_ANSWER, date: "2024-09-05" }, CONTEXT)?.date).toBe("2024-09-05");
    });

    it("an unknown account becomes null rather than a guess", () => {
        expect(normalizeDraft({ ...MODEL_ANSWER, accountName: "Amex" }, CONTEXT)?.accountName).toBeNull();
    });

    it("a new category keeps a new parent, and a known one maps to the ledger's spelling with no parent", () => {
        const created = normalizeDraft(
            { ...MODEL_ANSWER, categoryName: "Car wash", parentCategoryName: "Vehicle" },
            CONTEXT
        );
        expect(created?.categoryName).toBe("Car wash");
        expect(created?.parentCategoryName).toBe("Vehicle");

        const known = normalizeDraft(
            { ...MODEL_ANSWER, categoryName: "coffee", parentCategoryName: "Vehicle" },
            CONTEXT
        );
        expect(known?.categoryName).toBe("Coffee");
        expect(known?.parentCategoryName).toBeNull();
    });

    it("a refund slip is income", () => {
        expect(normalizeDraft({ ...MODEL_ANSWER, kind: "refund" }, CONTEXT)?.income).toBeTruthy();
    });

    it("negative or non-finite printed lines become null", () => {
        const draft = normalizeDraft({ ...MODEL_ANSWER, subtotal: -1, tax: Number.NaN, tip: 2 }, CONTEXT);
        expect(draft?.subtotal).toBeNull();
        expect(draft?.tax).toBeNull();
        expect(draft?.tip).toBe(2);
    });
});

describe("normalizeItems", () => {
    it("drops a leading quantity from the name only when it is the quantity the model reported", () => {
        const names = normalizeItems([
            { name: "2 LECHE ENTERA 1L", price: 1.9, quantity: 2 },
            { name: "3x Yogur natural", price: 1.8, quantity: 3 },
            { name: "2 LECHE ENTERA 1L", price: 1.9, quantity: 1 },
            { name: "1000 Islas dressing", price: 2, quantity: 1 },
            { name: "2", price: 2, quantity: 2 },
            { name: "2% Milk", price: 3, quantity: 2 },
            { name: "2x2% Milk", price: 3, quantity: 2 },
        ]).map((item) => item.name);
        expect(names).toStrictEqual([
            "LECHE ENTERA 1L",
            "Yogur natural",
            "2 LECHE ENTERA 1L",
            "1000 Islas dressing",
            "2",
            "2% Milk",
            "2% Milk",
        ]);
    });

    it("a nonsense quantity is one; a fractional one keeps three decimals", () => {
        expect(normalizeItems([{ name: "Kg", price: 3, quantity: 0 }])[0]?.quantity).toBe(1);
        expect(normalizeItems([{ name: "Kg", price: 3, quantity: 1.23456 }])[0]?.quantity).toBe(1.235);
    });
});

describe("LANGUAGE_PATTERN", () => {
    it("accepts a device locale with script, region and extension subtags, and refuses junk", () => {
        expect(LANGUAGE_PATTERN.test("es-ES")).toBeTruthy();
        expect(LANGUAGE_PATTERN.test("sr-Latn-RS-u-ca-gregory")).toBeTruthy();
        expect(LANGUAGE_PATTERN.test("zh-Hant-TW-u-ca-chinese-nu-hanidec")).toBeTruthy();
        expect(LANGUAGE_PATTERN.test("not a tag")).toBeFalsy();
        expect(LANGUAGE_PATTERN.test("en-toolongsubtag")).toBeFalsy();
    });
});

describe("scan guard ladder", () => {
    it("never sends a photo from a build that asked about other AI providers", async () => {
        vi.stubEnv("ANTHROPIC_API_KEY", "test-anthropic-key");
        const t = convexTest(schema, modules);
        const identity = await seedAuthUser(t);
        const { aiConsent: _consent, ...oldBuild } = BASE_ARGS;

        await expect(authenticatedAs(t, identity).action(api.receiptScan.scan, oldBuild)).resolves.toMatchObject({
            status: "notConfigured",
        });
    });

    it("returns invalid for an oversized, empty or non-JPEG image and for a malformed date, currency or region", async () => {
        vi.stubEnv("ANTHROPIC_API_KEY", "test-anthropic-key");
        const t = convexTest(schema, modules);
        const asUser = authenticatedAs(t, await seedAuthUser(t));
        const invalid = { receipt: null, status: "invalid" };

        await expect(
            asUser.action(api.receiptScan.scan, { ...BASE_ARGS, image: new ArrayBuffer(MAX_IMAGE_BYTES + 1) })
        ).resolves.toStrictEqual(invalid);
        await expect(
            asUser.action(api.receiptScan.scan, { ...BASE_ARGS, image: new ArrayBuffer(0) })
        ).resolves.toStrictEqual(invalid);
        await expect(
            asUser.action(api.receiptScan.scan, {
                ...BASE_ARGS,
                image: new Uint8Array([0x89, 0x50, 0x4e, 0x47]).buffer,
            })
        ).resolves.toStrictEqual(invalid);
        await expect(asUser.action(api.receiptScan.scan, { ...BASE_ARGS, today: "yesterday" })).resolves.toStrictEqual(
            invalid
        );
        await expect(asUser.action(api.receiptScan.scan, { ...BASE_ARGS, currency: "usd" })).resolves.toStrictEqual(
            invalid
        );
        await expect(asUser.action(api.receiptScan.scan, { ...BASE_ARGS, regionCode: "Spain" })).resolves.toStrictEqual(
            invalid
        );
    });

    it("only debits a usable receipt, while hourly and global guards still cover failures and retries", async () => {
        const t = convexTest(schema, modules);
        rateLimiterTest.register(t);
        revenuecatTest.register(t);
        const client = authenticatedAs(t, await seedAuthUser(t));
        const { model } = fakeModel([fails(), answers({ ...MODEL_ANSWER, found: false }), answers(MODEL_ANSWER)], {
            repeat: true,
        });
        vi.spyOn(models, "resolveTextModel").mockReturnValue(Effect.succeed(Option.some(model)));
        const scan = () => client.action(api.receiptScan.scan, { ...BASE_ARGS, captureId: "one-scan" });
        await expect(scan()).resolves.toMatchObject({ status: "providerError" });
        await expect(scan()).resolves.toMatchObject({ status: "unclear" });
        await expect(t.run(({ db }) => db.query("captureReservations").first())).resolves.toBeNull();
        await expect(client.query(api.limits.mine, {})).resolves.toMatchObject({ automaticEntries: { used: 0 } });
        await expect(scan()).resolves.toMatchObject({ status: "ok" });
        await expect(scan()).resolves.toMatchObject({ status: "ok" });
        vi.spyOn(rateLimiter, "limit").mockResolvedValueOnce({ ok: false, retryAfter: 1000 });
        await expect(scan()).resolves.toMatchObject({ status: "rateLimited" });
        const limits = await client.query(api.limits.mine, {});
        expect(limits?.automaticEntries.used).toBe(1);
        expect(limits?.receiptScan.value).toBeLessThan(6);
    });

    it("a global reject spends none of the caller's captures", async () => {
        vi.stubEnv("ANTHROPIC_API_KEY", "test-anthropic-key");
        const t = convexTest(schema, modules);
        rateLimiterTest.register(t);
        revenuecatTest.register(t);
        const identity = await seedAuthUser(t);
        vi.spyOn(rateLimiter, "limit").mockImplementation(async (_ctx, name) =>
            name === "receiptScanGlobal" ? { ok: false, retryAfter: 1000 } : { ok: true, retryAfter: undefined }
        );

        await expect(authenticatedAs(t, identity).action(api.receiptScan.scan, BASE_ARGS)).resolves.toStrictEqual({
            receipt: null,
            status: "rateLimited",
        });
        await expect(t.run((ctx) => ctx.db.query("captureReservations").collect())).resolves.toHaveLength(0);
    });

    it("returns notEntitled once a free user's capture pool is spent, before any model call", async () => {
        vi.stubEnv("ANTHROPIC_API_KEY", "test-anthropic-key");
        const t = convexTest(schema, modules);
        rateLimiterTest.register(t);
        revenuecatTest.register(t);
        const identity = await seedAuthUser(t);
        const tokenIdentifier = await authenticatedAs(t, identity).run(
            async (ctx) => (await ctx.auth.getUserIdentity())?.tokenIdentifier
        );
        if (!tokenIdentifier) {
            throw new Error("Expected an authenticated identity");
        }

        await t.run((ctx) =>
            reader.limit(ctx, "capturesFree", {
                config: { ...FREE_CAPTURE_CONFIG, start: Date.now() },
                count: FREE_CAPTURE_CONFIG.rate,
                key: tokenIdentifier,
            })
        );

        await expect(authenticatedAs(t, identity).action(api.receiptScan.scan, BASE_ARGS)).resolves.toStrictEqual({
            receipt: null,
            status: "notEntitled",
        });
    });

    it("returns rateLimited once the per-user bucket is exhausted, before any model call", async () => {
        vi.stubEnv("ANTHROPIC_API_KEY", "test-anthropic-key");
        const t = convexTest(schema, modules);
        rateLimiterTest.register(t);
        revenuecatTest.register(t);
        const identity = await seedAuthUser(t);
        const asUser = authenticatedAs(t, identity);
        const tokenIdentifier = await asUser.run(async (ctx) => (await ctx.auth.getUserIdentity())?.tokenIdentifier);
        if (!tokenIdentifier) {
            throw new Error("Expected an authenticated identity");
        }

        const burst = await runEdge(perUserBurst("receiptScan", false));
        await t.run(async (ctx) =>
            rateLimiter.limit(ctx, "receiptScanPerUser", {
                config: burst,
                count: burst.capacity,
                key: tokenIdentifier,
            })
        );

        await expect(asUser.action(api.receiptScan.scan, BASE_ARGS)).resolves.toStrictEqual({
            receipt: null,
            status: "rateLimited",
        });
    });
});
