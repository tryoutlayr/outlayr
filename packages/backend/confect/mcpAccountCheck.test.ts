/// <reference types="vite/client" />

import mcpTest from "@convex-dev/mcp/test";
import revenuecatTest from "convex-revenuecat/test";
import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import { api, internal } from "../convex/_generated/api";
import schema from "../convex/schema";
import { authenticatedAs, categoryPush, modules, seedProUser } from "./test.helpers";

const CHECK = Date.parse("2026-10-05T15:00:00Z");
const user = { connectionId: "test", scopes: ["ledger:read", "ledger:write", "ledger:edit"] };

beforeEach(() => {
    vi.stubEnv("CONVEX_SITE_URL", "https://example.convex.site");
    vi.useFakeTimers({ now: CHECK, toFake: ["Date"] });
});

afterEach(() => {
    vi.unstubAllEnvs();
    vi.useRealTimers();
});

async function setup() {
    const t = convexTest(schema, modules);
    mcpTest.register(t);
    revenuecatTest.register(t);
    const identity = await seedProUser(t);
    const owner = { ...user, userId: identity.userId };
    await authenticatedAs(t, identity).mutation(api.sync.push, {
        deviceId: "phone",
        rows: [categoryPush("food", "Food", false)],
    });
    const { id: accountId } = await t.mutation(internal.mcpManagement.createAccount, {
        currency: "USD",
        initialBalance: 100,
        kind: "asset",
        name: "Checking",
        user: owner,
    });
    return {
        account: async () => {
            const { accounts } = await t.query(internal.mcpLedger.accountBalances, { user: owner });
            return accounts[0];
        },
        log: (amount: number, date?: string) =>
            t.mutation(internal.mcpEntries.logEntry, {
                account: "Checking",
                amount,
                categoryId: "food",
                currency: "USD",
                kind: "expense",
                user: owner,
                ...(date && { date }),
            }),
        mark: (balance: number, idempotencyKey: string) =>
            t.mutation(internal.mcpManagement.markAccountChecked, { accountId, balance, idempotencyKey, user: owner }),
        moves: () =>
            t.run(async (ctx) => [
                ...(await ctx.db.query("transactions").collect()),
                ...(await ctx.db.query("transfers").collect()),
                ...(await ctx.db.query("outsideMoves").collect()),
            ]),
    };
}

describe("mark_account_checked", () => {
    it("keeps the first check when it is retried after money moved", async () => {
        const { account, log, mark, moves } = await setup();
        const checked = await mark(100, "october");
        const { checkedAt, version } = checked;
        expect(checked).toMatchObject({ balanceAtCheck: 100, checked: true, difference: 0 });
        await expect(account()).resolves.toMatchObject({
            checkedAt: expect.stringContaining("2026-10-05T15:00"),
            version,
        });
        await expect(moves()).resolves.toHaveLength(0);

        vi.setSystemTime(CHECK + 60_000);
        await log(30);
        const retried = await mark(100, "october");
        expect(retried).toMatchObject({ checked: true, checkedAt, ledgerBalance: 70, version });
        await expect(account()).resolves.toMatchObject({ balance: 70, balanceAtCheck: 100, checkedAt });
        await expect(mark(70, "october")).rejects.toThrow("different request");
    });

    it("returns the difference without saving, and takes the same request once the ledger is right", async () => {
        const { account, log, mark, moves } = await setup();
        const before = await account();
        await expect(mark(87.5, "october")).resolves.toMatchObject({
            balanceAtCheck: null,
            checked: false,
            checkedAt: null,
            difference: -12.5,
            ledgerBalance: 100,
        });
        await expect(account()).resolves.toStrictEqual(before);
        await expect(moves()).resolves.toHaveLength(0);

        await log(12.5);
        await expect(mark(87.5, "october")).resolves.toMatchObject({ balanceAtCheck: 87.5, checked: true });
    });

    it("moves the balance at the check when an entry is logged later with an earlier date", async () => {
        const { account, log, mark } = await setup();
        await mark(100, "october");
        vi.setSystemTime(CHECK + 60_000);
        await log(5);
        await log(20, "2026-10-01");
        await expect(account()).resolves.toMatchObject({ balance: 75, balanceAtCheck: 80 });
    });
});
