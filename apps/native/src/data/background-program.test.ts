import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Logger from "effect/Logger";
import * as AtomRegistry from "effect/reactivity/AtomRegistry";
import * as Stream from "effect/Stream";
import type { AppStateStatus } from "react-native";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import type { Database } from "@/db/client";
import { transactions } from "@/db/schema";
import { migratedDatabase, storedMetaText, storeMetaText } from "@/db/test-database";
import { REMINDER_CUSTOM } from "@/domain/reminder";
import { WatchAppState, WatchTableWrites } from "@/lib/app-events";
import * as DailyReminderSync from "@/lib/daily-reminder-sync";
import * as DueReminderSync from "@/lib/due-reminder-sync";
import { asCloudCall } from "@/lib/fake-cloud";
import { reconcileDailyReminder } from "@/lib/reminder-sync";
import { Reminders } from "@/lib/reminders";
import { appRuntime } from "@/lib/runtime";
import { PUBLISH_DEBOUNCE_MS } from "@/lib/sync-cadence";
import * as SystemSync from "@/lib/system-sync";
import { watchable } from "@/lib/test-watch";

import { Meta } from "./app-meta-core";
import * as BackgroundProgram from "./background-program";
import type { RateWireRow } from "./rates";
import * as RecurrenceSweep from "./recurrence-sweep";

const flush = () => vi.advanceTimersByTimeAsync(0);

vi.mock("expo-notifications", () => ({}));
vi.mock("expo-localization", () => ({
    getCalendars: () => [{ timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone }],
    getLocales: () => [],
}));

// The preset-label pass reads the active ledger, which cannot touch the filesystem under the node runner.
vi.mock("@/lib/active-profile", () => ({
    activeProfileId: () => undefined,
    ledgerKey: () => "personal",
    readProfileSwitch: () => [],
}));

describe("background program", () => {
    let db: Database;
    let registry: AtomRegistry.AtomRegistry;
    let walk: () => Promise<void>;
    const events: string[] = [];
    const appState = watchable<AppStateStatus>();
    const tableWrites = watchable<string>();
    const pendingWrites = watchable<undefined>();
    const recentRates = watchable<RateWireRow[]>();

    const record = (event: string) => async () => {
        events.push(event);
    };
    const step = (event: string) => () =>
        Effect.sync(() => {
            events.push(event);
        });

    const start = (sync: () => Effect.Effect<void, Error> = step("daily")) => {
        const services = Layer.mergeAll(
            DailyReminderSync.layer,
            DueReminderSync.layer,
            RecurrenceSweep.layer,
            SystemSync.layer
        ).pipe(
            Layer.provideMerge(
                Layer.mergeAll(
                    Layer.succeed(RecurrenceSweep.RecurrenceWalk, {
                        backfill: () => Effect.promise(() => walk()),
                        repair: () => Effect.succeed(0),
                    }),
                    Layer.succeed(SystemSync.SystemSources, {
                        access: Stream.empty,
                        pullRates: asCloudCall(async () => ({ rows: [], windowStart: "2026-10-01" })),
                        watchPendingWrites: pendingWrites.watch,
                        watchRecentRates: recentRates.watch,
                    }),
                    Layer.succeed(WatchAppState, appState.watch),
                    Layer.succeed(WatchTableWrites, tableWrites.watch)
                )
            )
        );
        registry = AtomRegistry.make({
            initialValues: [
                [
                    appRuntime.layer,
                    Layer.mergeAll(BackgroundProgram.layer.pipe(Layer.provide(services)), Logger.layer([])),
                ],
            ],
        });
        const surfaces = Layer.mergeAll(
            Layer.succeed(DailyReminderSync.DailyReminderSteps, { arm: () => Effect.void, sync }),
            Layer.succeed(DueReminderSync.DueReminderPasses, {
                installment: step("installments"),
                subscription: step("subscriptions"),
            }),
            Layer.succeed(SystemSync.SystemSurfaces, {
                indexSpotlight: () => Effect.void,
                publishWidgets: step("widgets"),
            })
        );
        const unmount = registry.mount(
            appRuntime.atom(
                BackgroundProgram.BackgroundProgram.pipe(
                    Effect.flatMap((program) => program.run(db)),
                    Effect.provide(surfaces)
                )
            )
        );
        return flush().then(() => unmount);
    };

    beforeEach(() => {
        vi.useFakeTimers();
        db = migratedDatabase();
        events.length = 0;
        walk = record("walked");
    });

    afterEach(() => {
        registry.dispose();
        vi.useRealTimers();
        vi.unstubAllEnvs();
    });

    it("replaces the queued Caracas reminder with 21:00 in Madrid when the device zone changes", async () => {
        vi.stubEnv("TZ", "America/Caracas");
        vi.setSystemTime(new Date("2026-12-14T12:00:00Z"));
        await Effect.runPromise(
            Effect.all([
                Meta.set(db, "showNotifications", true),
                Meta.set(db, "weeklyRecap", false),
                Meta.set(db, "notificationOption", REMINDER_CUSTOM),
                Meta.set(db, "notificationHour", 21),
            ])
        );
        const pending = new Map<string, Date>();
        await start(() =>
            reconcileDailyReminder(db).pipe(
                Effect.provideService(Reminders, {
                    cancel: (ids) =>
                        Effect.sync(() => {
                            for (const id of ids) {
                                pending.delete(id);
                            }
                        }),
                    pendingIds: () => Effect.succeed([...pending.keys()]),
                    permission: () => Effect.succeed("granted"),
                    request: () => Effect.succeed("granted"),
                    schedule: ({ id, fireAt }) =>
                        Effect.sync(() => {
                            pending.set(id, fireAt);
                        }),
                })
            )
        );
        const first = () => Math.min(...Array.from(pending.values(), (date) => date.getTime()));
        expect(first()).toBe(Date.parse("2026-12-14T21:00:00-04:00"));

        // A catch-up without a foreground event isolates the zone change from the usual foreground refresh.
        vi.stubEnv("TZ", "Europe/Madrid");
        pendingWrites.emit(undefined);
        await flush();
        expect(storedMetaText(db, "timeZoneMirrored")).toBe("Europe/Madrid");
        expect(first()).toBe(Date.parse("2026-12-14T21:00:00+01:00"));
        expect([...pending.values()]).not.toContainEqual(new Date("2026-12-14T21:00:00-04:00"));
    });

    it("re-files legacy days on open and after a home change", async () => {
        storeMetaText(db, "homeTimeZone", "Europe/Madrid");
        const original = { date: new Date(1000), day: new Date(123), month: new Date(456) };
        await db
            .insert(transactions)
            .values({ ...original, amount: 10, id: "legacy", income: false, updatedAt: original.date });
        await start();
        await vi.waitFor(() => expect(storedMetaText(db, "dayZone")).toBe("Europe/Madrid"));
        await expect(db.select().from(transactions)).resolves.toMatchObject([
            { day: new Date("1970-01-01T00:00:00+01:00"), month: new Date("1970-01-01T00:00:00+01:00") },
        ]);
        storeMetaText(db, "homeTimeZone", "America/Caracas");
        tableWrites.emit("appMeta");
        await vi.waitFor(() => expect(storedMetaText(db, "dayZone")).toBe("America/Caracas"));
        await expect(db.select().from(transactions)).resolves.toMatchObject([
            { day: new Date("1969-12-31T00:00:00-04:00"), month: new Date("1969-12-01T00:00:00-04:00") },
        ]);
    });

    it("reconciles due reminders and rebuilds the widgets only once the sweep has committed", async () => {
        const committed = Promise.withResolvers<undefined>();
        walk = async () => {
            await committed.promise;
            events.push("walked");
        };
        await start();
        await vi.advanceTimersByTimeAsync(10_000);
        expect(events).toStrictEqual(["daily"]);

        committed.resolve(undefined);
        await flush();
        await vi.advanceTimersByTimeAsync(PUBLISH_DEBOUNCE_MS);

        expect(events).toStrictEqual(["daily", "walked", "subscriptions", "installments", "widgets"]);
    });
});
