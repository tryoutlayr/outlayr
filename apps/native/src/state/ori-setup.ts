import * as Effect from "effect/Effect";

import { accountsRepo } from "@/data/accounts-core";
import { Meta } from "@/data/app-meta-core";
import { categoriesRepo, ensureCategoryByName } from "@/data/categories-core";
import { readOriSettings } from "@/data/ori-settings";
import { setCurrency } from "@/data/settings-core";
import type { Database } from "@/db/client";
import type { SettingWrite, SetupWrite } from "@/domain/ori-setup";
import { setBudgetAlerts, syncBudgetPush } from "@/lib/budget-push";
import { posthog } from "@/lib/posthog";
import { THEME_OPTIONS } from "@/theme/theme-preference";

import type { BrandLogo } from "./brand-logo";
import { rearmInstallmentReminders } from "./surfaces-commands";

const nothing = Effect.void;

const storeSetting = Effect.fn("OriSetup.storeSetting")(function* storeSetting(
    db: Database,
    { setting, value }: Pick<SettingWrite, "setting" | "value">
) {
    switch (setting) {
        case "currency": {
            yield* setCurrency(db, value);
            return nothing;
        }
        case "hideAmounts": {
            yield* Meta.set(db, "hideAmounts", value === "on");
            return nothing;
        }
        case "reminders": {
            yield* Meta.set(db, "showNotifications", value === "on");
            return nothing;
        }
        case "theme": {
            const chosen = THEME_OPTIONS.find(({ preference }) => preference === value);
            yield* Meta.set(db, "colorScheme", chosen?.value ?? 0);
            return nothing;
        }
        case "budgetAlerts": {
            // Kept outside the database, so it waits until everything in there is saved.
            return Effect.sync(() => setBudgetAlerts(value === "on")).pipe(Effect.andThen(syncBudgetPush(db)));
        }
        default: {
            return setting satisfies never;
        }
    }
});

/** Puts back the ones that still are as Ori left them. */
export const undoSettings = Effect.fn("OriSetup.undoSettings")(function* undoSettings(
    db: Database,
    writes: readonly SettingWrite[]
) {
    const now = readOriSettings(db);
    for (const { setting, value, was } of writes) {
        if (now[setting] === value && was !== value) {
            yield* Effect.flatten(storeSetting(db, { setting, value: was }));
        }
    }
});

/** Writes one change and returns what to do about it once every other one is in too. */
export const carryOutSetup = Effect.fn("OriSetup.carryOut")(function* carryOutSetup(
    db: Database,
    write: SetupWrite,
    logo: BrandLogo
) {
    switch (write.do) {
        case "addAccount": {
            const { balance, currency, kind, name } = write;
            yield* accountsRepo.create(db, { currency, initialBalance: balance, kind, name, ...logo });
            return nothing;
        }
        case "archiveAccount": {
            yield* accountsRepo.archive(db, write.account.id);
            return Effect.sync(() => rearmInstallmentReminders(db));
        }
        case "renameAccount": {
            yield* accountsRepo.update(db, write.account.id, { name: write.name });
            return nothing;
        }
        case "addCategory": {
            const { category, income, parent } = write;
            const { color, icon, name } = category;
            yield* ensureCategoryByName(db, name, income, icon, color, { parentId: parent?.id ?? null });
            return nothing;
        }
        case "renameCategory": {
            yield* categoriesRepo.update(db, write.category.id, { name: write.name });
            return nothing;
        }
        default: {
            const { setting, value } = write;
            const after = yield* storeSetting(db, write);
            return after.pipe(
                Effect.tap(() =>
                    Effect.sync(() => {
                        if (value === "on" || value === "off") {
                            posthog?.capture("setting_changed", { enabled: value === "on", setting });
                        }
                    })
                )
            );
        }
    }
});
