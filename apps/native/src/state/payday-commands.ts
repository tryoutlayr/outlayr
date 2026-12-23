import { zonedCalendar } from "@outlayr/money/zoned-calendar";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

import { Meta } from "@/data/app-meta-core";
import { ensureCategoryByName } from "@/data/categories-core";
import { captureEntrySaved } from "@/data/entry-filed-core";
import { ledgerZoneOf } from "@/data/ledger-zone";
import { transactionsRepo } from "@/data/transactions-core";
import type { Database } from "@/db/client";
import { transaction } from "@/db/transaction";
import { presetForName } from "@/domain/category-presets";
import { paySchedules } from "@/domain/payday";
import type { PayPattern } from "@/domain/payday";

import { createCommand } from "./atom-command";
import { logged } from "./entry-save";

class PaydayError extends Schema.TaggedError<PaydayError>()("PaydayError", { cause: Schema.Defect() }) {
    override get message(): string {
        return "The payday could not be saved";
    }
}

export interface PaydayInput {
    accountId: string | null;
    amount: number;
    /** The category past pay was filed under. Without one, pay is filed as a paycheck. */
    categoryId?: string | null;
    currency: string;
    db: Database;
    name: string;
    next: Date;
    /** Null when the pay varies: one paycheck, nothing repeats. */
    pattern: PayPattern | null;
    /** "suggestion" when a detected payday was saved as it stood. */
    source?: "form" | "suggestion";
}

export const savePayday = Effect.fn("Payday.save")(function* savePayday(input: PaydayInput) {
    const { db, next, pattern } = input;
    const now = yield* DateTime.nowAsDate;
    const zone = yield* ledgerZoneOf(db);
    const calendar = zonedCalendar(zone);
    const preset = presetForName("Paycheck");
    const categoryId =
        input.categoryId ?? (yield* ensureCategoryByName(db, preset.name, true, preset.icon, preset.color));
    // Noon stays on its day in every nearby zone. Today's pay is already here, so it counts from now.
    const filedAt = (day: Date) => {
        const { date, month, year } = calendar.parts(day.getTime());
        return calendar.dayKey(day.getTime()) === calendar.dayKey(now.getTime())
            ? now
            : calendar.at(year, month, date, 12);
    };
    const schedules =
        pattern === null
            ? [{ anchorDay: null, coefficient: 1, date: next, type: null }]
            : paySchedules(pattern, next, zone);
    // One write: half of a twice-a-month payday would read as a pay cut.
    const ids = yield* transaction(
        db,
        Effect.all(
            schedules.map(({ anchorDay, coefficient, date, type }) =>
                transactionsRepo.createInTransaction(
                    db,
                    {
                        accountId: input.accountId,
                        amount: input.amount,
                        categoryId,
                        currency: input.currency,
                        date: filedAt(date),
                        details: null,
                        income: true,
                        note: input.name,
                        onceRecurring: type !== null,
                        recurringAnchorDay: anchorDay,
                        recurringCoefficient: coefficient,
                        ...(type !== null && { recurringType: type }),
                    },
                    // "Payday" is not a merchant, so nothing should go looking for its logo.
                    { logoCandidate: false }
                )
            )
        ),
        (cause) => new PaydayError({ cause })
    );
    yield* logged("Failed to remember whether pay varies")(Meta.set(db, "payVaries", pattern === null));
    captureEntrySaved({
        inApp: { has_people: false, has_split: false, is_subscription: pattern !== null },
        income: true,
        mode: "create",
        source: input.source ?? "form",
    });
    return ids;
});

export const savePaydayCommand = createCommand({ execute: savePayday, label: "payday:save" });

export const setPayVariesCommand = createCommand({
    execute: ({ db }: { db: Database }) => Meta.set(db, "payVaries", true),
    label: "payday:varies",
});

const dismissPayday = Effect.fn("Payday.dismiss")(function* dismissPayday(input: { db: Database; key: string }) {
    const dismissed = yield* Meta.get(input.db, "dismissedPaydays");
    if (!dismissed.includes(input.key)) {
        yield* Meta.set(input.db, "dismissedPaydays", [...dismissed, input.key]);
    }
});

export const dismissPaydayCommand = createCommand({ execute: dismissPayday, label: "payday:dismiss" });
