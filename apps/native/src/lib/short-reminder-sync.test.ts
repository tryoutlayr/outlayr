import { DEVICE_ZONE } from "@outlayr/money/zoned-calendar";
import * as Effect from "effect/Effect";
import { afterEach, expect, test, vi } from "vite-plus/test";

import { Meta } from "@/data/app-meta-core";
import { migratedDatabase } from "@/db/test-database";
import type { ReminderPermission } from "@/domain/reminder";
import type { Shortage } from "@/domain/short-reminder";

import { Reminders } from "./reminders";
import type { DatedReminder } from "./reminders";
import { syncShortReminder } from "./short-reminder-sync";

vi.mock("expo-notifications", () => ({}));

const day = (date: number, hour = 0) => new Date(2027, 0, date, hour);
const bill = (id: string, balance = -100): Shortage => ({
    currency: "USD",
    zone: DEVICE_ZONE,
    exact: true,
    payday: day(15),
    row: {
        id,
        amount: -400,
        balance,
        date: day(14),
        name: id,
        source: { kind: "transaction", category: null, id, recurring: false },
    },
});

async function setup() {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(day(10));
    const db = migratedDatabase();
    await Effect.runPromise(Meta.set(db, "installmentReminders", true));
    const pending = new Map<string, DatedReminder>();
    const sync = (shortage: Shortage | null, permission: ReminderPermission = "granted") =>
        Effect.runPromise(
            syncShortReminder(db, shortage).pipe(
                Effect.provideService(Reminders, {
                    cancel: (ids) =>
                        Effect.sync(() => {
                            for (const id of ids) {
                                pending.delete(id);
                            }
                        }),
                    pendingIds: () => Effect.succeed([...pending.keys()]),
                    permission: () => Effect.succeed(permission),
                    request: () => Effect.succeed(permission),
                    schedule: (notice) =>
                        Effect.sync(() => {
                            pending.set(notice.id, notice);
                        }),
                })
            )
        );
    return { db, pending, sync };
}

afterEach(() => {
    vi.useRealTimers();
});

test("only a different bill can warn again after delivery, even when the first bill returns", async () => {
    const { pending, sync } = await setup();
    await sync(bill("Rent"));
    await sync(bill("Rent", -200));
    expect([...pending.values()]).toMatchObject([{ fireAt: day(11, 8), body: expect.stringContaining("200") }]);
    vi.setSystemTime(day(11, 9));
    pending.clear();
    await sync(bill("Rent", -300));
    expect(pending.size).toBe(0);
    await sync(bill("School"));
    expect([...pending.values()]).toMatchObject([{ fireAt: day(12, 8), title: expect.stringContaining("School") }]);
    vi.setSystemTime(day(12, 9));
    pending.clear();
    await sync(bill("Rent"));
    expect(pending.size).toBe(0);
});

test("a cancelled warning has not fired and a dismissal only blocks a delivery within its window", async () => {
    const { db, pending, sync } = await setup();
    await sync(bill("Rent"));
    await sync(null, "unknown");
    expect(pending.size).toBe(1);
    await sync(null);
    expect(pending.size).toBe(0);
    vi.setSystemTime(day(11, 9));
    await Effect.runPromise(Meta.set(db, "oriTodayDismissed", [{ key: "short", until: day(12).getTime() }]));
    await sync(bill("Rent"));
    expect([...pending.values()]).toMatchObject([{ fireAt: day(12, 8) }]);
    await Effect.runPromise(Meta.set(db, "oriTodayDismissed", [{ key: "short", until: day(13).getTime() }]));
    await sync(bill("Rent"));
    expect(pending.size).toBe(0);
    await Effect.runPromise(Meta.set(db, "oriTodayDismissed", []));
    await sync(bill("Rent"));
    expect(pending.size).toBe(1);
    await Effect.runPromise(Meta.set(db, "installmentReminders", false));
    await sync(bill("Rent"), "unknown");
    expect(pending.size).toBe(0);
});
