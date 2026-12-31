/// <reference types="vite/client" />

import mcpTest from "@convex-dev/mcp/test";
import rateLimiterTest from "@convex-dev/rate-limiter/test";
import { LEDGER_CELLS_VERSION } from "@outlayr/money/ledger-cells";
import revenuecatTest from "convex-revenuecat/test";
import { convexTest } from "convex-test";
import type { WithoutSystemFields } from "convex/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import { api, internal } from "../convex/_generated/api";
import type { Doc } from "../convex/_generated/dataModel";
import schema from "../convex/schema";
import { accountDeletionJob, asIdentity, modules, revokePro, seedAuthUser, seedProUser } from "./test.helpers";
import type { SeededIdentity } from "./test.helpers";

type TestClient = ReturnType<typeof setup>;
type TxRow = WithoutSystemFields<Doc<"transactions">>;

const at = (iso: string) => Date.parse(iso);
const NOW = at("2027-01-05T15:00:00Z");
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const OWNER_ID = 777;

interface FakePayment {
    readonly date_last_updated: string;
    readonly id: number;
    readonly status: string;
}

const payment = (id: number, fields: Record<string, unknown> = {}) => ({
    currency_id: "CLP",
    date_approved: "2027-01-03T15:00:00.000-04:00",
    date_created: "2027-01-03T15:00:00.000-04:00",
    date_last_updated: "2027-01-03T15:00:00.000-04:00",
    id,
    operation_type: "regular_payment",
    payment_type_id: "credit_card",
    statement_descriptor: "MERPAGO*CAFE LUNA",
    status: "approved",
    transaction_amount: 4500,
    transaction_details: { net_received_amount: 0, total_paid_amount: 4500 },
    ...fields,
});

/** The three endpoints the client may call. Anything else fails the test. */
const fakeMercadoPago = () => {
    const server = {
        accessToken: "access-1",
        calls: [] as string[],
        issued: 1,
        onExchange: async () => {},
        onRefresh: async () => {},
        onSearch: async () => {},
        paid: [] as FakePayment[],
        received: [] as FakePayment[],
        refreshToken: "refresh-1",
        tokenBodies: [] as Record<string, string>[],
        tokenStatus: 200,
        userId: OWNER_ID,
    };
    const token = async (body: Record<string, string>) => {
        server.tokenBodies.push(body);
        if (server.tokenStatus !== 200) {
            return Response.json({ message: "down" }, { status: server.tokenStatus });
        }
        if (body["grant_type"] === "refresh_token") {
            await server.onRefresh();
            if (body["refresh_token"] !== server.refreshToken) {
                return Response.json({ error: "invalid_grant" }, { status: 400 });
            }
            server.issued += 1;
            server.accessToken = `access-${server.issued}`;
            server.refreshToken = `refresh-${server.issued}`;
        } else {
            await server.onExchange();
        }
        return Response.json({
            access_token: server.accessToken,
            expires_in: 15_552_000,
            refresh_token: server.refreshToken,
            user_id: server.userId,
        });
    };
    const search = (query: URLSearchParams) => {
        const from = Date.parse(query.get("begin_date") ?? "") || 0;
        const offset = Number(query.get("offset"));
        const all = (query.has("payer.id") ? server.paid : server.received)
            .filter((row) => Date.parse(row.date_last_updated) >= from)
            .toSorted((a, b) => Date.parse(a.date_last_updated) - Date.parse(b.date_last_updated));
        return Response.json({ paging: { total: all.length }, results: all.slice(offset, offset + 50) });
    };
    vi.stubGlobal("fetch", async (input: URL | string, init?: RequestInit) => {
        const request = new Request(input, init);
        const url = new URL(request.url);
        server.calls.push(`${request.method} ${url.origin}${url.pathname}`);
        if (url.pathname === "/oauth/token") {
            return token(await request.json());
        }
        if (request.headers.get("authorization") !== `Bearer ${server.accessToken}`) {
            return Response.json({}, { status: 401 });
        }
        if (url.pathname === "/users/me") {
            return Response.json({ email: "luna@example.com", first_name: "Luna", last_name: "Paz" });
        }
        if (url.pathname === "/v1/payments/search") {
            await server.onSearch();
            return search(url.searchParams);
        }
        throw new Error(`unexpected request to ${url.pathname}`);
    });
    return server;
};

function setup() {
    const t = convexTest(schema, modules);
    mcpTest.register(t);
    rateLimiterTest.register(t);
    revenuecatTest.register(t);
    return t;
}

const envelope = (userId: string, localId: string, seq: number) => ({
    deletedAt: null,
    deviceId: "phone",
    localId,
    seq,
    updatedAt: 1,
    userId,
});

const seedLedger = (t: TestClient, userId: string) =>
    t.run(async (ctx) => {
        for (const [index, name] of ["Groceries", "Salary"].entries()) {
            await ctx.db.insert("categories", {
                ...envelope(userId, name, index + 1),
                color: null,
                dateCreated: null,
                emoji: null,
                icon: null,
                income: name === "Salary",
                name,
                parentId: null,
                sortOrder: 0,
            });
        }
        await ctx.db.insert("syncState", {
            cells: { building: false, run: 0, version: LEDGER_CELLS_VERSION },
            nextSeq: 1000,
            userId,
        });
    });

const paramsOf = (url: string) => new URL(url).searchParams;

const start = async (t: TestClient, who: SeededIdentity, platform: "android" | "ios" | "web" = "ios") => {
    const { url } = await asIdentity(t, who).action(api.mercadopago.startLink, { platform });
    return paramsOf(url).get("state") ?? "";
};

const finish = (t: TestClient, who: SeededIdentity, state: string) =>
    asIdentity(t, who).action(api.mercadopago.finishLink, { code: "code-1", state });

const rows = <Table extends "bankAccounts" | "bankEntries" | "mercadopagoLinks" | "mercadopagoSignIns">(
    t: TestClient,
    table: Table
) => t.run((ctx) => ctx.db.query(table).collect());

const linkRow = async (t: TestClient) => {
    const [link] = await rows(t, "mercadopagoLinks");
    if (link === undefined) {
        throw new Error("expected a link");
    }
    return link;
};

const live = (t: TestClient) =>
    t.run(async (ctx) =>
        (await ctx.db.query("transactions").collect())
            .filter((row) => row.deletedAt === null)
            .map(({ accountId, amount, currency, income, note }) => ({ accountId, amount, currency, income, note }))
    );

const sync = async (t: TestClient) => t.action(internal.mercadopago.sync, { linkId: (await linkRow(t))._id });

/** A Pro account with a ledger and Mercado Pago linked, before its first sync. */
const linked = async () => {
    const server = fakeMercadoPago();
    const t = setup();
    const owner = await seedProUser(t, { sessionMs: 365 * DAY });
    await seedLedger(t, owner.userId);
    await finish(t, owner, await start(t, owner));
    return { owner, server, t };
};

beforeEach(() => {
    vi.useFakeTimers({ now: NOW });
    vi.stubEnv("MERCADOPAGO_CLIENT_ID", "app-1");
    vi.stubEnv("MERCADOPAGO_CLIENT_SECRET", "secret-1");
    vi.stubEnv("CONVEX_SITE_URL", "https://edge.example.com");
    vi.stubEnv("SITE_URL", "https://app.example.com");
    vi.stubEnv("NATIVE_APP_URL", "outlayr://");
});

afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
});

describe("signing in", () => {
    it("never links the account of whoever opened somebody else's sign-in link", async () => {
        const server = fakeMercadoPago();
        const t = setup();
        const attacker = await seedProUser(t);
        const victim = await seedProUser(t);
        const state = await start(t, attacker);

        const returned = await t.fetch(`/mercadopago/callback?code=code-1&state=${state}`);

        // The public address hands the code on and links nothing by itself.
        expect(returned.status).toBe(302);
        expect(returned.headers.get("location")).toBe(`outlayr://mercadopago?code=code-1&state=${state}`);
        await expect(finish(t, victim, state)).rejects.toThrow("MERCADOPAGO_SIGN_IN_EXPIRED");
        // The state is spent, so its owner cannot use it with the victim's code either.
        await expect(finish(t, attacker, state)).rejects.toThrow("MERCADOPAGO_SIGN_IN_EXPIRED");
        expect(server.calls).toStrictEqual([]);
        await expect(rows(t, "mercadopagoLinks")).resolves.toStrictEqual([]);
    });

    it("returns to the web app for a web sign-in and nowhere for a state it did not start", async () => {
        fakeMercadoPago();
        const t = setup();
        const state = await start(t, await seedProUser(t), "web");

        const denied = await t.fetch(`/mercadopago/callback?error=access_denied&state=${state}`);
        const unknown = await t.fetch(`/mercadopago/callback?code=code-1&state=${"a".repeat(43)}`);

        expect(denied.headers.get("location")).toBe(
            `https://app.example.com/settings/connections/mercado-pago?error=denied&state=${state}`
        );
        expect(unknown.status).toBe(400);
        expect(unknown.headers.get("location")).toBeNull();
    });

    it("sends the secret behind the challenge, and takes each state once and for ten minutes", async () => {
        const server = fakeMercadoPago();
        const t = setup();
        const owner = await seedProUser(t);
        const { url } = await asIdentity(t, owner).action(api.mercadopago.startLink, { platform: "ios" });
        const state = paramsOf(url).get("state") ?? "";

        await finish(t, owner, state);

        const verifier = server.tokenBodies[0]?.["code_verifier"] ?? "";
        const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
        expect(paramsOf(url).get("code_challenge")).toBe(Buffer.from(digest).toString("base64url"));
        expect(url).not.toContain(verifier);
        await expect(finish(t, owner, state)).rejects.toThrow("MERCADOPAGO_SIGN_IN_EXPIRED");

        const late = await start(t, owner);
        vi.setSystemTime(NOW + 11 * MINUTE);
        await expect(finish(t, owner, late)).rejects.toThrow("MERCADOPAGO_SIGN_IN_EXPIRED");
    });

    it("keeps the tokens out of the tables and out of what the app reads", async () => {
        const { owner, t } = await linked();

        const stored = JSON.stringify([await rows(t, "mercadopagoLinks"), await rows(t, "bankAccounts")]);
        const read = JSON.stringify(await asIdentity(t, owner).query(api.mercadopago.state, {}));

        expect(stored).not.toMatch(/access-1|refresh-1/);
        expect(read).not.toMatch(/access-1|refresh-1|777/);
    });

    it("refuses a different Mercado Pago account until the linked one is disconnected", async () => {
        const { owner, server, t } = await linked();
        server.userId = 888;

        await expect(finish(t, owner, await start(t, owner))).rejects.toThrow("MERCADOPAGO_OTHER_ACCOUNT");
        await expect(linkRow(t)).resolves.toMatchObject({ ownerId: "777" });

        await asIdentity(t, owner).mutation(api.mercadopago.disconnect, {});
        await finish(t, owner, await start(t, owner));
        await expect(linkRow(t)).resolves.toMatchObject({ ownerId: "888" });
    });

    it("needs Pro, a configured server and an account that is staying", async () => {
        fakeMercadoPago();
        const t = setup();
        const free = await seedAuthUser(t);
        const owner = await seedProUser(t);
        const state = await start(t, owner);

        await expect(start(t, free)).rejects.toThrow("PRO_REQUIRED");
        vi.stubEnv("MERCADOPAGO_CLIENT_SECRET", "");
        await expect(start(t, owner)).rejects.toThrow("MERCADOPAGO_UNAVAILABLE");
        vi.stubEnv("MERCADOPAGO_CLIENT_SECRET", "secret-1");
        await t.run((ctx) => ctx.db.insert("accountDeletionJobs", accountDeletionJob(owner.userId)));
        await expect(finish(t, owner, state)).rejects.toThrow();
        await expect(rows(t, "mercadopagoLinks")).resolves.toStrictEqual([]);
    });
});

describe("importing", () => {
    it("files both directions once, with no ledger account, and stays out of the bank screens", async () => {
        const { owner, server, t } = await linked();
        server.paid = [payment(1), payment(2, { status: "rejected" }), payment(3, { operation_type: "account_fund" })];
        server.received = [
            payment(3, { operation_type: "account_fund" }),
            payment(4, {
                currency_id: "BRL",
                description: "Aluguel",
                statement_descriptor: null,
                transaction_details: { net_received_amount: 95.5, total_paid_amount: 100 },
            }),
        ];

        await sync(t);
        await sync(t);

        const entries = await live(t);
        expect(entries).toHaveLength(2);
        expect(entries).toMatchObject([
            { accountId: null, amount: 4500, currency: "CLP", income: false, note: "CAFE LUNA" },
            { accountId: null, amount: 95.5, currency: "BRL", income: true, note: "Aluguel" },
        ]);
        await expect(asIdentity(t, owner).query(api.mercadopago.state, {})).resolves.toMatchObject({
            allowed: true,
            available: true,
            link: {
                account: { email: "luna@example.com", name: "Luna Paz" },
                imported: 2,
                status: "active",
                syncedAt: expect.any(Number),
            },
        });
        const { link } = (await asIdentity(t, owner).query(api.mercadopago.state, {})) ?? {};
        expect(link?.recent.map(({ kind }) => kind).toSorted()).toStrictEqual(["card", "received"]);
        const overview = await asIdentity(t, owner).query(api.banking.overview, {});
        expect(JSON.stringify(overview)).not.toContain("Mercado Pago");
    });

    it("picks a long history up where the last run left it", async () => {
        const { server, t } = await linked();
        // One page more than a run reads, each payment a minute after the last.
        server.paid = Array.from({ length: 1001 }, (_, index) =>
            payment(index + 1, {
                date_last_updated: new Date(at("2026-06-01T00:00:00Z") + index * MINUTE).toISOString(),
                status: index === 1000 ? "approved" : "rejected",
            })
        );

        await sync(t);
        await expect(live(t)).resolves.toStrictEqual([]);
        await expect(linkRow(t)).resolves.toMatchObject({ status: "importing" });

        await sync(t);
        await expect(live(t)).resolves.toHaveLength(1);
        await expect(linkRow(t)).resolves.toMatchObject({ status: "active" });
    });

    it("brings in a payment approved later, files its refund and voids one charged back", async () => {
        const { server, t } = await linked();
        server.paid = [payment(1, { status: "pending" }), payment(2), payment(3)];
        await sync(t);
        await expect(live(t)).resolves.toHaveLength(2);

        const later = { date_last_updated: "2027-01-05T14:00:00.000Z" };
        server.paid = [
            payment(1, later),
            payment(2, {
                ...later,
                refunds: [{ amount: 1500, date_created: "2027-01-05T13:00:00.000Z", id: 91, status: "approved" }],
                transaction_amount_refunded: 1500,
            }),
            payment(3, { ...later, status: "charged_back" }),
        ];
        await sync(t);

        expect((await live(t)).map(({ amount, income }) => [amount, income])).toStrictEqual(
            expect.arrayContaining([
                [4500, false],
                [4500, false],
                [1500, true],
            ])
        );
        await expect(live(t)).resolves.toHaveLength(3);
    });

    it("links the purchase an Apple Pay tap already logged instead of filing it twice", async () => {
        const { owner, server, t } = await linked();
        await t.run((ctx) =>
            ctx.db.insert("transactions", {
                ...envelope(owner.userId, "tap-1", 10),
                accountId: null,
                amount: 4500,
                amountUsd: null,
                categoryId: "Groceries",
                currency: "CLP",
                customColor: null,
                date: at("2027-01-03T19:00:00Z"),
                day: at("2027-01-03T00:00:00Z"),
                details: null,
                emoji: null,
                exchangeRate: null,
                exchangeRateType: null,
                icon: null,
                imageColor: null,
                imageKey: null,
                income: false,
                month: at("2027-01-01T00:00:00Z"),
                note: "Cafe Luna",
                onceRecurring: false,
                recurringCoefficient: 1,
                recurringEndDate: null,
                recurringType: 0,
            } satisfies TxRow)
        );
        server.paid = [payment(1)];

        await sync(t);

        await expect(live(t)).resolves.toHaveLength(1);
        await expect(rows(t, "bankEntries")).resolves.toMatchObject([
            { key: "bank:mercadopago:paid:1", kind: "card", localId: "tap-1", origin: "linked" },
        ]);
    });

    it("reaches what was received even when what was paid fills every run", async () => {
        const { server, t } = await linked();
        // One instant that takes exactly one run to read, and every new sync reads its last hour again.
        server.paid = Array.from({ length: 500 }, (_, index) => payment(index + 1, { status: "rejected" }));
        server.received = [payment(5000, { description: "Aluguel" })];
        for (let run = 0; run < 4; run += 1) {
            await sync(t);
        }
        await expect(live(t)).resolves.toHaveLength(1);

        server.received.push(payment(5001, { description: "Venda" }));
        for (let run = 0; run < 4; run += 1) {
            await sync(t);
        }
        await expect(live(t)).resolves.toHaveLength(2);
    });

    it("leaves alone an entry of the same amount from another day and another place", async () => {
        const { owner, server, t } = await linked();
        await t.run((ctx) =>
            ctx.db.insert("transactions", {
                ...envelope(owner.userId, "tap-1", 10),
                accountId: null,
                amount: 4500,
                amountUsd: null,
                categoryId: "Groceries",
                currency: "CLP",
                customColor: null,
                date: at("2027-01-02T12:00:00Z"),
                day: at("2027-01-03T00:00:00Z"),
                details: null,
                emoji: null,
                exchangeRate: null,
                exchangeRateType: null,
                icon: null,
                imageColor: null,
                imageKey: null,
                income: false,
                month: at("2027-01-01T00:00:00Z"),
                note: "Farmacia",
                onceRecurring: false,
                recurringCoefficient: 1,
                recurringEndDate: null,
                recurringType: 0,
            } satisfies TxRow)
        );
        server.paid = [payment(1)];

        await sync(t);

        await expect(live(t)).resolves.toHaveLength(2);
    });
});

describe("keeping access", () => {
    it("saves the new pair before the new token is used", async () => {
        const { server, t } = await linked();
        const { grant: before } = await linkRow(t);
        vi.setSystemTime(NOW + 160 * DAY);
        let atFirstSearch: string | undefined;
        server.onSearch = async () => {
            atFirstSearch ??= (await linkRow(t)).grant;
        };

        await sync(t);

        expect(server.tokenBodies.at(-1)).toMatchObject({ grant_type: "refresh_token", refresh_token: "refresh-1" });
        expect(atFirstSearch).toBeDefined();
        expect(atFirstSearch).not.toBe(before);
        // The saved pair is the one that works: the next refresh spends the second token.
        vi.setSystemTime(NOW + 320 * DAY);
        await sync(t);
        expect(server.tokenBodies.at(-1)).toMatchObject({ refresh_token: "refresh-2" });
        await expect(linkRow(t)).resolves.toMatchObject({ status: "active" });
    });

    it("runs one sync at a time, so a refresh token is never spent twice", async () => {
        const { server, t } = await linked();
        vi.setSystemTime(NOW + 160 * DAY);
        server.onRefresh = async () => {
            server.onRefresh = async () => {};
            await sync(t);
        };

        await sync(t);

        expect(server.tokenBodies.filter((body) => body["grant_type"] === "refresh_token")).toHaveLength(1);
    });

    it("asks for a new sign-in only when the access is refused, and drops the tokens then", async () => {
        const { owner, server, t } = await linked();
        await sync(t);
        // Expired, and the token endpoint is down: nothing says the access ended.
        vi.setSystemTime(NOW + 181 * DAY);
        server.tokenStatus = 503;
        await sync(t);
        const waiting = await linkRow(t);
        expect(waiting).toMatchObject({ failures: 1, status: "active" });
        expect(waiting.dueAt).toBeGreaterThan(NOW + 181 * DAY);

        server.tokenStatus = 200;
        server.refreshToken = "spent-elsewhere";
        await sync(t);
        const ended = await linkRow(t);
        expect(ended.status).toBe("reconnect");
        expect(ended.grant).toBeUndefined();
        expect(ended.dueAt).toBeUndefined();

        await finish(t, owner, await start(t, owner));
        await expect(linkRow(t)).resolves.toMatchObject({ _id: ended._id, paid: ended.paid, status: "active" });
    });
});

describe("ending a link", () => {
    it("does not link an account the person disconnected while its sign-in was finishing", async () => {
        const { owner, server, t } = await linked();
        const state = await start(t, owner);
        server.onExchange = async () => {
            await asIdentity(t, owner).mutation(api.mercadopago.disconnect, {});
        };

        await expect(finish(t, owner, state)).rejects.toThrow("MERCADOPAGO_SIGN_IN_EXPIRED");

        await expect(rows(t, "mercadopagoLinks")).resolves.toStrictEqual([]);
        await expect(rows(t, "bankAccounts")).resolves.toStrictEqual([]);
    });

    it("writes nothing from a sync that was running when the person disconnected", async () => {
        const { owner, server, t } = await linked();
        server.paid = [payment(1)];
        server.onSearch = async () => {
            await asIdentity(t, owner).mutation(api.mercadopago.disconnect, {});
        };

        await sync(t);

        await expect(live(t)).resolves.toStrictEqual([]);
        await expect(rows(t, "mercadopagoLinks")).resolves.toStrictEqual([]);
        await expect(rows(t, "bankAccounts")).resolves.toStrictEqual([]);
    });

    it("keeps the entries after disconnecting, and does not repeat them after linking again", async () => {
        const { owner, server, t } = await linked();
        server.paid = [payment(1)];
        await sync(t);

        await asIdentity(t, owner).mutation(api.mercadopago.disconnect, {});
        await expect(live(t)).resolves.toHaveLength(1);
        await finish(t, owner, await start(t, owner));
        await sync(t);

        await expect(live(t)).resolves.toHaveLength(1);
    });

    it("removes the access when the account is deleted, and stops a sync once deletion starts", async () => {
        const { owner, server, t } = await linked();
        server.paid = [payment(1)];
        await start(t, owner);
        server.onSearch = async () => {
            await t.run((ctx) => ctx.db.insert("accountDeletionJobs", accountDeletionJob(owner.userId)));
        };
        await sync(t);
        await expect(live(t)).resolves.toStrictEqual([]);
        await t.run(async (ctx) => {
            for (const job of await ctx.db.query("accountDeletionJobs").collect()) {
                await ctx.db.delete(job._id);
            }
        });

        const { resumeSecret } = await asIdentity(t, owner).mutation(api.accountDeletion.prepare, {});
        await t.mutation(api.accountDeletion.recordAppleRevocation, { resumeSecret });
        let phase = "";
        while (phase !== "purged") {
            ({ phase } = await t.mutation(api.accountDeletion.advance, { resumeSecret }));
        }

        await expect(rows(t, "mercadopagoLinks")).resolves.toStrictEqual([]);
        await expect(rows(t, "mercadopagoSignIns")).resolves.toStrictEqual([]);
    });

    it("removes the access with the person's data, without queueing it as a bank to disconnect", async () => {
        const { owner, t } = await linked();
        await start(t, owner);
        vi.setSystemTime(NOW + MINUTE);

        await asIdentity(t, owner).mutation(api.dataErasure.erase, {
            before: Date.now(),
            starters: [],
            userId: owner.userId,
        });

        await expect(rows(t, "mercadopagoLinks")).resolves.toStrictEqual([]);
        await expect(rows(t, "mercadopagoSignIns")).resolves.toStrictEqual([]);
        await expect(rows(t, "bankAccounts")).resolves.toStrictEqual([]);
        await expect(t.run((ctx) => ctx.db.query("dataErasures").collect())).resolves.toMatchObject([{ banks: [] }]);
    });

    it("stops when Pro lapses, and disconnects only once RevenueCat confirms it", async () => {
        const { owner, server, t } = await linked();
        server.paid = [payment(1)];
        await revokePro(t, owner);

        await sync(t);
        await expect(live(t)).resolves.toStrictEqual([]);

        vi.stubEnv("REVENUECAT_SECRET_KEY", "rc-secret");
        vi.stubGlobal("fetch", async () => Response.json({}, { status: 503 }));
        await t.action(internal.mercadopago.sweep, { cursor: null });
        await expect(rows(t, "mercadopagoLinks")).resolves.toHaveLength(1);

        vi.stubEnv("REVENUECAT_SECRET_KEY", "");
        await t.action(internal.mercadopago.sweep, { cursor: null });
        await expect(rows(t, "mercadopagoLinks")).resolves.toStrictEqual([]);
        await expect(rows(t, "bankAccounts")).resolves.toStrictEqual([]);
    });
});

describe("scheduling", () => {
    it("starts due links and forgets sign-ins nobody finished", async () => {
        const { owner, t } = await linked();
        await sync(t);
        await start(t, owner);
        const { dueAt = 0 } = await linkRow(t);
        const queued = () =>
            t.run(async (ctx) =>
                (await ctx.db.system.query("_scheduled_functions").collect()).filter(
                    ({ name, state }) => name.includes("mercadopago") && state.kind === "pending"
                )
            );
        const before = (await queued()).length;

        vi.setSystemTime(dueAt - 1);
        await t.mutation(internal.mercadopago.dispatch, {});
        await expect(queued()).resolves.toHaveLength(before);
        await expect(rows(t, "mercadopagoSignIns")).resolves.toStrictEqual([]);

        vi.setSystemTime(dueAt);
        await t.mutation(internal.mercadopago.dispatch, {});
        await expect(queued()).resolves.toHaveLength(before + 1);
    });
});
