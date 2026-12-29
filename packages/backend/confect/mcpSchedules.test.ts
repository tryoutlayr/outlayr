/// <reference types="vite/client" />

import mcpTest from "@convex-dev/mcp/test";
import { ERASED_DATE } from "@outlayr/money/erase";
import { occurrenceId } from "@outlayr/money/occurrence";
import { RECURRING_TYPE } from "@outlayr/money/recurrence";
import { chainOf, chargeAt, chargeRow, RETIRED, walk } from "@outlayr/money/schedule";
import revenuecatTest from "convex-revenuecat/test";
import { convexTest } from "convex-test";
import type { FunctionArgs } from "convex/server";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import { api, internal } from "../convex/_generated/api";
import type { Doc } from "../convex/_generated/dataModel";
import schema from "../convex/schema";
import { activePauses, recurringBookOf, seedOf } from "./lib/recurringBook";
import type { Seed } from "./lib/recurringBook";
import type { CorrectedCharge, Schedules, ScheduleView } from "./mcpSchedules";
import { authenticatedAs, modules, seedProUser } from "./test.helpers";

type PushRow = FunctionArgs<typeof api.sync.push>["rows"][number];
type Fields = Extract<PushRow, { table: "transactions" }>["fields"];
type View = typeof ScheduleView.Type;

const at = (iso: string) => Date.parse(iso);
const caracas = () => -4 * 3_600_000;
const EVERYTHING = ["ledger:read", "ledger:edit"];

const entry = (localId: string, fields: Partial<Fields>): PushRow => ({
    deletedAt: null,
    fields: {
        accountId: null,
        amount: 800,
        amountUsd: fields.amount ?? 800,
        categoryId: null,
        currency: "USD",
        customColor: null,
        // 22:00 on the 1st in Caracas, already the 2nd in UTC.
        date: at("2026-12-02T02:00:00Z"),
        day: at("2026-12-01T04:00:00Z"),
        details: null,
        emoji: null,
        exchangeRate: 1,
        exchangeRateType: null,
        icon: null,
        imageColor: null,
        imageKey: null,
        income: false,
        month: at("2026-12-01T04:00:00Z"),
        note: "Rent",
        onceRecurring: true,
        recurringAnchorDay: 1,
        recurringCoefficient: 1,
        recurringEndDate: null,
        recurringType: RECURRING_TYPE.monthly,
        ...fields,
    },
    localId,
    table: "transactions",
    updatedAt: 1,
});

// Otherwise the first test loads the server's modules inside its own five seconds.
beforeAll(async () => {
    vi.stubEnv("CONVEX_SITE_URL", "https://example.convex.site");
    const t = convexTest(schema, modules);
    mcpTest.register(t);
    await t.fetch("/mcp", { method: "POST" });
});

beforeEach(() => {
    vi.stubEnv("CONVEX_SITE_URL", "https://example.convex.site");
    vi.useFakeTimers({ now: at("2026-12-29T15:00:00Z"), toFake: ["Date"] });
});

afterEach(() => {
    vi.unstubAllEnvs();
    vi.useRealTimers();
});

async function connected(rows: PushRow[], scopes = EVERYTHING) {
    const t = convexTest(schema, modules);
    mcpTest.register(t);
    revenuecatTest.register(t);
    const owner = await seedProUser(t);
    const push = (deviceId: string, pushed: PushRow[]) =>
        authenticatedAs(t, owner).mutation(api.sync.push, { deviceId, rows: pushed });
    await push("phone", [
        {
            deletedAt: null,
            fields: { value: "America/Caracas" },
            localId: "homeTimeZone",
            table: "appMeta",
            updatedAt: 1,
        },
        ...rows,
    ]);
    const { apiKey } = await t.action(internal.mcp.createApiKeyForUser, { scopes, userId: owner.userId });
    const call = async (name: string, args: Record<string, unknown> = {}) => {
        const response = await t.fetch("/mcp", {
            body: JSON.stringify({ id: 1, jsonrpc: "2.0", method: "tools/call", params: { arguments: args, name } }),
            headers: {
                accept: "application/json, text/event-stream",
                authorization: `Bearer ${apiKey}`,
                "content-type": "application/json",
                "mcp-protocol-version": "2025-06-18",
            },
            method: "POST",
        });
        const { result } = (await response.json()) as { result: { content: { text: string }[]; isError?: boolean } };
        const text = result.content[0]?.text ?? "";
        if (result.isError === true) {
            throw new TypeError(text);
        }
        return JSON.parse(text) as unknown;
    };
    const stored = () => t.run((ctx) => ctx.db.query("transactions").collect());
    const rowOf = async (localId: string) => {
        const row = (await stored()).find((each) => each.localId === localId);
        if (!row) {
            throw new Error(`No row ${localId}`);
        }
        return row;
    };
    return {
        act: async (tool: string, args: Record<string, unknown>) => (await call(tool, args)) as View,
        correct: async (args: Record<string, unknown>) =>
            (await call("correct_posted_charge", args)) as typeof CorrectedCharge.Type,
        list: async () => ((await call("list_schedules")) as typeof Schedules.Type).schedules,
        live: async () => (await stored()).filter((row) => row.deletedAt === null),
        // What the web lists as paused, each with a Resume button.
        pauses: async () => {
            const metas = await t.run((ctx) => ctx.db.query("appMeta").collect());
            const today = new Date(Date.now() + caracas()).toISOString().slice(0, 10);
            return activePauses(recurringBookOf(metas.find((row) => row.key === "recurring")?.value), today);
        },
        push,
        quoteEuro: (date: string, rate: number) =>
            t.run((ctx) =>
                ctx.db.insert("exchangeRates", {
                    date,
                    fetchedAt: 0,
                    quote: "EUR",
                    rate,
                    rateType: "official",
                    source: "openexchangerates",
                })
            ),
        rowOf,
    };
}

/** What a phone pushes after launching on `today` with an old copy of a carrier: its newest charge holds the chain. */
function lateSweep(carrier: Doc<"transactions"> | Seed, today: string): PushRow[] {
    const seed = "_id" in carrier ? seedOf(carrier) : carrier;
    const now = at(`${today}T15:00:00Z`);
    const charges = [];
    for (const wallMs of walk(chainOf(seed, caracas))) {
        const charge = chargeAt(wallMs, caracas);
        if (charge.day > today && charges.length > 0) {
            break;
        }
        charges.push(charge);
    }
    const swept = charges.map((charge, index) => {
        const carries = index === charges.length - 1;
        const {
            deletedAt,
            id,
            imageUri: _file,
            reminderLeadDays: _lead,
            updatedAt: _stamp,
            ...row
        } = chargeRow(seed, charge, carries, now, caracas);
        const fields = {
            ...row,
            amountUsd: row.amount,
            date: charge.at,
            day: row.day.getTime(),
            month: row.month.getTime(),
            recurringEndDate: carries ? seed.recurringEndDate : null,
        };
        return { ...entry(id, fields), deletedAt, updatedAt: now };
    });
    const { localId, ...fields } = seed;
    return [
        ...swept,
        { deletedAt: null, fields: { ...fields, ...RETIRED }, localId, table: "transactions", updatedAt: now },
    ];
}

const day = (row: { date: number }) => new Date(row.date + caracas()).toISOString().slice(0, 10);

describe("update_schedule", () => {
    it("moves a monthly payment from the 1st to the 28th, once, even when a phone syncs after the old day", async () => {
        const { act, list, live, push, rowOf } = await connected([entry("rent", {})]);
        const before = await rowOf("rent");
        const [rent] = await list();
        expect(rent).toMatchObject({ dayOfMonth: 1, id: "rent", nextCharge: "2027-01-01", state: "active" });

        const move = { expectedVersion: rent?.version, patch: { nextDate: "2027-01-28" }, scheduleId: "rent" };
        const moved = await act("update_schedule", move);
        expect(moved).toMatchObject({ amount: 800, dayOfMonth: 28, nextCharge: "2027-01-28", state: "active" });
        await expect(act("update_schedule", move)).resolves.toStrictEqual(moved);
        await expect(list()).resolves.toStrictEqual([moved]);

        vi.setSystemTime(at("2027-01-05T15:00:00Z"));
        await push("phone", lateSweep(before, "2027-01-05"));
        await expect(list()).resolves.toStrictEqual([moved]);
        const kept = await live();
        expect(kept.map((row) => [day(row), row.amount, row.recurringType])).toStrictEqual([
            ["2026-12-01", 800, RECURRING_TYPE.none],
            ["2027-01-28", 800, RECURRING_TYPE.monthly],
        ]);

        vi.setSystemTime(at("2027-01-29T15:00:00Z"));
        await expect(list()).resolves.toMatchObject([{ dayOfMonth: 28, id: moved.id, nextCharge: "2027-02-28" }]);
    });

    it("keeps a new amount when a late phone posts the same day at the old one", async () => {
        const { act, live, push, rowOf } = await connected([entry("rent", {})]);
        const before = await rowOf("rent");
        await act("update_schedule", { expectedVersion: before.seq, patch: { amount: 900 }, scheduleId: "rent" });

        vi.setSystemTime(at("2027-01-05T15:00:00Z"));
        await push("phone", lateSweep(before, "2027-01-05"));

        expect((await live()).map((row) => [day(row), row.amount])).toStrictEqual([
            ["2026-12-01", 800],
            ["2027-01-01", 900],
        ]);
    });

    it("comes back to the 31st after a short month", async () => {
        const pending = { date: at("2027-02-28T16:00:00Z"), note: "Card", recurringAnchorDay: 31 };
        const { act, list, rowOf } = await connected([entry("rent", {}), entry("card", pending)]);
        const target = async (scheduleId: string) => ({ expectedVersion: (await rowOf(scheduleId)).seq, scheduleId });

        const patch = { dayOfMonth: 31, nextDate: "2027-02-28" };
        await act("update_schedule", { ...(await target("rent")), patch });
        // An edit in place that leaves the day alone must not turn the clamped 28th into the new day.
        await act("update_schedule", { ...(await target("card")), patch: { amount: 20, interval: 2 } });

        vi.setSystemTime(at("2027-03-01T15:00:00Z"));
        const schedules = await list();
        expect(schedules.map(({ amount, nextCharge }) => [amount, nextCharge])).toStrictEqual([
            [800, "2027-03-31"],
            [20, "2027-04-30"],
        ]);
    });

    it("refuses a stale version, a date behind the ledger's today and an end before the next charge", async () => {
        // 21:00 on Dec 29 in Caracas, already Dec 30 in UTC.
        vi.setSystemTime(at("2026-12-30T01:00:00Z"));
        const { act, list, rowOf } = await connected([entry("rent", {})]);
        const { seq } = await rowOf("rent");
        const update = (patch: Record<string, string | number>, expectedVersion = seq) =>
            act("update_schedule", { expectedVersion, patch, scheduleId: "rent" });

        await expect(update({ amount: 900 }, seq - 1)).rejects.toThrow("Schedule changed");
        await expect(update({ nextDate: "2026-12-29" })).rejects.toThrow("after today");
        await expect(update({ until: "2026-12-31" })).rejects.toThrow("before its next charge");
        await expect(list()).resolves.toMatchObject([{ amount: 800, version: seq }]);
        await expect(update({ nextDate: "2026-12-30" })).resolves.toMatchObject({ nextCharge: "2026-12-30" });
    });

    it("files a midnight charge on its own day when the clocks skip that midnight", async () => {
        vi.setSystemTime(at("2027-09-01T15:00:00Z"));
        const { act, push, rowOf } = await connected([
            entry("rent", { date: at("2027-08-10T04:00:00Z"), recurringAnchorDay: 10 }),
        ]);
        const zone = { deletedAt: null, fields: { value: "America/Santiago" }, localId: "homeTimeZone" };
        await push("phone", [{ ...zone, table: "appMeta", updatedAt: 2 }]);
        const { seq: expectedVersion } = await rowOf("rent");

        const moved = await act("update_schedule", {
            expectedVersion,
            patch: { nextDate: "2027-09-05" },
            scheduleId: "rent",
        });
        expect(moved.nextCharge).toBe("2027-09-05");
        expect((await rowOf(moved.id)).date).toBe(at("2027-09-05T04:00:00Z"));
    });

    it("follows an id from two charges ago to the row that holds the schedule now", async () => {
        const { act, rowOf } = await connected([
            entry("rent", { date: at("2026-10-02T02:00:00Z"), recurringType: RECURRING_TYPE.none }),
            entry("december", { occurrencePeriod: `${at("2026-12-02T02:00:00Z")}:1:1|rule/1/2/rent` }),
        ]);
        const { seq: expectedVersion } = await rowOf("december");
        await expect(
            act("update_schedule", { expectedVersion, patch: { amount: 900 }, scheduleId: "rent" })
        ).resolves.toMatchObject({ amount: 900, nextCharge: "2027-01-01" });
    });

    it("drops charges that are due but not posted only when asked", async () => {
        const { act, live, rowOf } = await connected([
            entry("rent", { date: at("2026-11-28T16:00:00Z"), recurringAnchorDay: 28 }),
        ]);
        const { seq: expectedVersion } = await rowOf("rent");
        const args = { expectedVersion, patch: { amount: 900 }, scheduleId: "rent" };

        await expect(act("update_schedule", args)).rejects.toThrow("Not posted yet: 2026-12-28");
        await act("update_schedule", { ...args, skipDue: true });

        expect((await live()).map((row) => [day(row), row.amount])).toStrictEqual([
            ["2026-11-28", 800],
            ["2027-01-28", 900],
        ]);
    });

    it("leaves a charge with a card fee to the app, which rewrites the fee with it", async () => {
        const { act, rowOf } = await connected([
            entry("rent", {}),
            entry("fee", { amount: 2, feeForId: "rent", onceRecurring: false, recurringType: 0 }),
        ]);
        const { seq: expectedVersion } = await rowOf("rent");
        await expect(
            act("update_schedule", { expectedVersion, patch: { amount: 900 }, scheduleId: "rent" })
        ).rejects.toThrow("card fee");
    });
});

describe("correct_posted_charge", () => {
    // Planned for the 28th at noon in Caracas.
    const check = { date: at("2026-12-28T16:00:00Z"), note: "Check", recurringAnchorDay: 28 };

    it("records a check that cleared on the 1st and keeps every later one on the 28th, once, past a late phone", async () => {
        vi.setSystemTime(at("2027-01-03T15:00:00Z"));
        const { correct, list, live, push, rowOf } = await connected([entry("check", check)]);
        const before = await rowOf("check");
        // 21:30 on the 1st in Caracas, already the 2nd in UTC.
        const args = {
            amount: 812.5,
            entryId: "check",
            expectedVersion: before.seq,
            timestamp: "2027-01-02T01:30:00Z",
        };
        const corrected = await correct(args);
        expect(corrected).toMatchObject({
            entry: { amount: 812.5, date: "2027-01-01", id: "check", repeat: null },
            schedule: { amount: 800, dayOfMonth: 28, nextCharge: "2027-01-28", state: "active" },
        });
        await expect(correct(args)).resolves.toStrictEqual(corrected);
        await expect(list()).resolves.toStrictEqual([corrected.schedule]);
        // Totals by month read the filing columns, not the instant.
        await expect(rowOf("check")).resolves.toMatchObject({
            day: at("2027-01-01T04:00:00Z"),
            month: at("2027-01-01T04:00:00Z"),
        });

        // The phone never saw the correction: it posts the 28th and hands on its own copy of the check.
        vi.setSystemTime(at("2027-01-29T15:00:00Z"));
        await push("phone", lateSweep(before, "2027-01-29"));
        expect((await live()).map((row) => [day(row), row.amount])).toStrictEqual([
            ["2027-01-01", 812.5],
            ["2027-01-28", 800],
        ]);
        await expect(list()).resolves.toMatchObject([{ amount: 800, dayOfMonth: 28, nextCharge: "2027-02-28" }]);
    });

    it("leaves one schedule when the late phone catches up on two charges at once", async () => {
        const { correct, list, live, push, rowOf } = await connected([entry("check", check)]);
        const before = await rowOf("check");
        await correct({ amount: 700, entryId: "check", expectedVersion: before.seq });

        await push("phone", lateSweep(before, "2027-03-01"));
        expect((await live()).map((row) => [day(row), row.amount])).toStrictEqual([
            ["2026-12-28", 700],
            ["2027-01-28", 800],
        ]);
        await expect(list()).resolves.toHaveLength(1);
        // Recently Deleted skips rows on this date, so nobody can restore a February charge that never happened.
        const february = await rowOf(occurrenceId("check", new Date("2027-02-28T16:00:00Z")));
        expect(february.date).toBe(ERASED_DATE.getTime());
    });

    it("answers a retry on an entry from before currencies were stored", async () => {
        const { correct, rowOf } = await connected([entry("check", { ...check, currency: null })]);
        const args = { amount: 700, entryId: "check", expectedVersion: (await rowOf("check")).seq };
        const corrected = await correct(args);
        await expect(correct(args)).resolves.toStrictEqual(corrected);
    });

    it("comes back to the 31st after a short month", async () => {
        vi.setSystemTime(at("2027-03-02T15:00:00Z"));
        const clamped = { ...check, date: at("2027-02-28T16:00:00Z"), recurringAnchorDay: 31 };
        const { correct, rowOf } = await connected([entry("check", clamped)]);
        const { seq: expectedVersion } = await rowOf("check");
        await expect(correct({ date: "2027-03-01", entryId: "check", expectedVersion })).resolves.toMatchObject({
            entry: { amount: 800, date: "2027-03-01" },
            schedule: { dayOfMonth: 31, nextCharge: "2027-03-31" },
        });
    });

    it("prices the correction at its own day and the next charge at the planned amount", async () => {
        const euros = { ...check, amount: 100, amountUsd: 200, currency: "EUR", exchangeRate: 0.5 };
        const { correct, quoteEuro, rowOf } = await connected([entry("check", euros)]);
        await quoteEuro("2026-12-20", 0.5);
        await quoteEuro("2026-12-29", 0.8);
        await quoteEuro("2027-01-28", 0.4);
        const { seq: expectedVersion } = await rowOf("check");
        const { schedule } = await correct({ amount: 120, date: "2026-12-29", entryId: "check", expectedVersion });
        await expect(rowOf("check")).resolves.toMatchObject({ amount: 120, amountUsd: 150, exchangeRate: 0.8 });
        await expect(rowOf(schedule?.id ?? "")).resolves.toMatchObject({
            amount: 100,
            amountUsd: 250,
            exchangeRate: 0.4,
        });
    });

    it("corrects a paused schedule's last charge, and neither a late phone nor the correction ends the pause", async () => {
        const { act, correct, list, live, push, rowOf } = await connected([entry("check", check)]);
        const before = await rowOf("check");
        const paused = await act("pause_schedule", { expectedVersion: before.seq, scheduleId: "check" });
        const { seq: expectedVersion } = await rowOf("check");
        await expect(correct({ amount: 700, entryId: "check", expectedVersion })).resolves.toMatchObject({
            schedule: paused,
        });

        vi.setSystemTime(at("2027-01-28T14:00:00Z"));
        await push("phone", lateSweep(before, "2027-01-28"));
        expect((await live()).map((row) => [day(row), row.amount])).toStrictEqual([["2026-12-28", 700]]);
        await expect(list()).resolves.toStrictEqual([paused]);
    });

    it("keeps a finished schedule that a new date can start again on its own terms", async () => {
        const over = { ...check, recurringEndDate: check.date };
        const { act, correct, list, rowOf } = await connected([entry("check", over)]);
        const args = { amount: 700, entryId: "check", expectedVersion: (await rowOf("check")).seq };
        const corrected = await correct(args);
        expect(corrected.schedule).toMatchObject({ amount: 800, id: "check", nextCharge: null, state: "finished" });
        await expect(correct(args)).resolves.toStrictEqual(corrected);

        await act("update_schedule", {
            expectedVersion: corrected.schedule?.version,
            patch: { nextDate: "2027-02-28", until: null },
            scheduleId: "check",
        });
        await expect(list()).resolves.toMatchObject([{ amount: 800, nextCharge: "2027-02-28", state: "active" }]);
    });

    it("writes nothing for a stale version, a future day, a charge still due or a plain edit or delete", async () => {
        const { act, correct, list, rowOf } = await connected([
            entry("check", check),
            entry("behind", { ...check, date: at("2026-11-28T16:00:00Z") }),
            entry("groceries", { onceRecurring: false, recurringType: RECURRING_TYPE.none }),
            entry("shared", check),
            {
                deletedAt: null,
                fields: { amount: 400, categoryId: null, sortOrder: 0, transactionId: "shared" },
                localId: "half",
                table: "transactionSplits",
                updatedAt: 1,
            },
        ]);
        const { seq: expectedVersion } = await rowOf("check");
        const before = await list();
        const target = { entryId: "check", expectedVersion };

        await expect(correct({ ...target, amount: 1, expectedVersion: expectedVersion - 1 })).rejects.toThrow(
            "Entry changed"
        );
        await expect(correct({ ...target, date: "2026-12-30" })).rejects.toThrow("future");
        await expect(act("update_entry", { ...target, amount: 1 })).rejects.toThrow("correct_posted_charge");
        await expect(act("delete_entry", target)).rejects.toThrow("correct_posted_charge");
        const other = async (entryId: string) =>
            correct({ amount: 1, entryId, expectedVersion: (await rowOf(entryId)).seq });
        await expect(other("behind")).rejects.toThrow("Not posted yet: 2026-12-28");
        await expect(other("groceries")).rejects.toThrow("update_entry");
        await expect(other("shared")).rejects.toThrow("split");
        await expect(list()).resolves.toStrictEqual(before);
    });
});

describe("pause_schedule and resume_schedule", () => {
    it("holds across a due date and a late phone, then resumes on the regular day", async () => {
        const { act, list, live, pauses, push, rowOf } = await connected([entry("rent", {})]);
        const before = await rowOf("rent");
        const paused = await act("pause_schedule", { expectedVersion: before.seq, scheduleId: "rent" });
        expect(paused).toMatchObject({ id: "rent", nextCharge: null, pausedSince: "2026-12-29", state: "paused" });
        await expect(act("pause_schedule", { expectedVersion: before.seq, scheduleId: "rent" })).resolves.toStrictEqual(
            paused
        );

        vi.setSystemTime(at("2027-01-05T15:00:00Z"));
        await push("phone", lateSweep(before, "2027-01-05"));
        expect((await live()).map(day)).toStrictEqual(["2026-12-01"]);

        const [{ seed } = { seed: null }] = await pauses();
        const resume = { expectedVersion: paused.version, scheduleId: "rent" };
        const resumed = await act("resume_schedule", resume);
        expect(resumed).toMatchObject({ nextCharge: "2027-02-01", state: "active" });
        await expect(act("resume_schedule", resume)).resolves.toStrictEqual(resumed);
        await expect(list()).resolves.toStrictEqual([resumed]);
        // The web resumes from the stored seed too, so none of its next charges may sit on a deleted id.
        expect(resumed.id).toBe(occurrenceId(seed?.localId ?? "", new Date("2027-02-02T02:00:00Z")));
        expect(resumed.id).not.toBe(occurrenceId("rent", new Date("2027-02-02T02:00:00Z")));
    });

    it("skips to the first charge from a given day and can be brought forward", async () => {
        const { act, list, live, rowOf } = await connected([entry("rent", {})]);
        const { seq: expectedVersion } = await rowOf("rent");
        const args = { expectedVersion, resumeOn: "2027-02-15", scheduleId: "rent" };
        const paused = await act("pause_schedule", args);
        expect(paused).toMatchObject({ nextCharge: "2027-03-01", state: "paused" });
        await expect(act("pause_schedule", args)).resolves.toStrictEqual(paused);

        const cheaper = await act("update_schedule", {
            expectedVersion: paused.version,
            patch: { amount: 700 },
            scheduleId: "rent",
        });
        const resume = { expectedVersion: cheaper.version, scheduleId: "rent" };
        const resumed = await act("resume_schedule", resume);
        expect(resumed).toMatchObject({ amount: 700, nextCharge: "2027-01-01", state: "active" });
        await expect(act("resume_schedule", resume)).resolves.toStrictEqual(resumed);
        await expect(list()).resolves.toStrictEqual([resumed]);
        expect((await live()).map((row) => [day(row), row.amount])).toStrictEqual([
            ["2026-12-01", 800],
            ["2027-01-01", 700],
        ]);
    });
});

describe("a withdrawn charge that is still ahead", () => {
    const ahead = { date: at("2027-01-02T02:00:00Z") };

    it("stays gone when the schedule is cut short of it during the pause", async () => {
        const { act, live, pauses, rowOf } = await connected([entry("rent", ahead)]);
        const paused = await act("pause_schedule", { expectedVersion: (await rowOf("rent")).seq, scheduleId: "rent" });
        const shorten = { expectedVersion: paused.version, patch: { until: "2026-12-31" }, scheduleId: "rent" };
        const cut = await act("update_schedule", shorten);
        expect(cut.state).toBe("finished");
        await expect(act("update_schedule", shorten)).resolves.toStrictEqual(cut);
        await expect(pauses()).resolves.toStrictEqual([]);
        await expect(act("resume_schedule", { expectedVersion: cut.version, scheduleId: "rent" })).rejects.toThrow(
            "no charge left"
        );
        await expect(live()).resolves.toStrictEqual([]);
    });

    it("leaves nothing for a phone that only posts after its next one was due", async () => {
        const { act, list, push, rowOf } = await connected([entry("rent", {})]);
        const { seq: expectedVersion } = await rowOf("rent");
        const paused = await act("pause_schedule", { expectedVersion, resumeOn: "2027-01-02", scheduleId: "rent" });
        expect(paused.nextCharge).toBe("2027-02-01");
        const held = await rowOf(occurrenceId("rent", new Date("2027-02-02T02:00:00Z")));
        const resumed = await act("resume_schedule", { expectedVersion: paused.version, scheduleId: "rent" });

        await push("phone", lateSweep(held, "2027-01-03"));
        await expect(list()).resolves.toStrictEqual([resumed]);
    });
});

describe("stop_schedule", () => {
    it("leaves the web nothing to resume when the paused schedule's first charge is still ahead", async () => {
        const { act, list, pauses, rowOf } = await connected([entry("rent", { date: at("2027-01-02T02:00:00Z") })]);
        const paused = await act("pause_schedule", { expectedVersion: (await rowOf("rent")).seq, scheduleId: "rent" });
        await expect(pauses()).resolves.toHaveLength(1);
        const stopped = await act("stop_schedule", { expectedVersion: paused.version, scheduleId: "rent" });
        await expect(pauses()).resolves.toStrictEqual([]);
        await expect(list()).resolves.toStrictEqual([stopped]);
        // The ledger's day steps back when the person flies west.
        vi.setSystemTime(Date.now() - 86_400_000);
        await expect(pauses()).resolves.toStrictEqual([]);
        await expect(list()).resolves.toStrictEqual([stopped]);
        expect(stopped.state).toBe("finished");
    });

    it("finishes a schedule that a new date can start again", async () => {
        const { act, list, rowOf } = await connected([entry("rent", {})]);
        const { seq: expectedVersion } = await rowOf("rent");
        const stopped = await act("stop_schedule", { expectedVersion, scheduleId: "rent" });
        expect(stopped).toMatchObject({ id: "rent", nextCharge: null, state: "finished" });
        await expect(act("stop_schedule", { expectedVersion, scheduleId: "rent" })).resolves.toStrictEqual(stopped);

        await act("update_schedule", {
            expectedVersion: stopped.version,
            patch: { nextDate: "2027-02-01", until: null },
            scheduleId: "rent",
        });
        await expect(list()).resolves.toMatchObject([{ nextCharge: "2027-02-01", state: "active", until: null }]);
    });

    it("ends a paused schedule along with the charge it would have resumed on", async () => {
        const { act, list, live, rowOf } = await connected([entry("rent", {})]);
        const { seq: expectedVersion } = await rowOf("rent");
        const paused = await act("pause_schedule", { expectedVersion, resumeOn: "2027-02-01", scheduleId: "rent" });
        const stop = { expectedVersion: paused.version, scheduleId: "rent" };
        const stopped = await act("stop_schedule", stop);
        expect(stopped).toMatchObject({ id: "rent", nextCharge: null, pausedSince: null, state: "finished" });
        await expect(act("stop_schedule", stop)).resolves.toStrictEqual(stopped);
        await expect(list()).resolves.toStrictEqual([stopped]);
        expect((await live()).map(day)).toStrictEqual(["2026-12-01"]);

        const patch = { nextDate: "2027-03-15", until: null };
        await act("update_schedule", { expectedVersion: stopped.version, patch, scheduleId: "rent" });
        await expect(list()).resolves.toMatchObject([{ nextCharge: "2027-03-15", state: "active" }]);
    });

    it("needs ledger:read as well as ledger:edit, since the result shows the schedule", async () => {
        const { act } = await connected([entry("rent", {})], ["ledger:edit"]);
        await expect(act("stop_schedule", { expectedVersion: 1, scheduleId: "rent" })).rejects.toThrow("ledger:read");
    });
});
