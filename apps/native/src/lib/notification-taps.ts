import { RECURRING_TYPE } from "@outlayr/money/recurrence";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import type { Notification } from "expo-notifications";
import type { Href } from "expo-router";

import { liveBudgetExists, OVERALL_BUDGET_ID } from "@/data/budgets-core";
import { readPlans } from "@/data/installments-core";
import { dropNotificationDebt, findNotificationDebt } from "@/data/notification-debts";
import { dismissDeviceWrite, drainDevicePendingWrites } from "@/data/pending-writes";
import { filedThisSession, pendingWriteTxId } from "@/data/pending-writes-core";
import { backfillRecurring } from "@/data/recurrence-backfill";
import { getTransactionById, lastLoggedEntry, transactionsRepo } from "@/data/transactions-core";
import { cardAccount, cardStillAsks, fileWaitingPurchases } from "@/data/wallet-state-core";
import type { Database } from "@/db/client";
import { CARD_CLOSE_REMINDER_PREFIX } from "@/domain/installment-reminder";
import type { NotificationDebt } from "@/domain/meta-values";
import { oriNoticeHref } from "@/domain/ori-open";
import { ProSetupStep } from "@/domain/pro-setup";
import { activeProfileId } from "@/lib/active-profile";
import { PRO_SETUP_ROUTE } from "@/lib/pro-setup-routes";
import { trackUsage } from "@/lib/usage-events";

import type { ChargeAction } from "./charge-actions";
import { warnAndContinue } from "./warn-and-continue";

const SubscriptionTap = Schema.Struct({ charge: Schema.String, subscription: Schema.String });
const ReminderTap = Schema.Union([
    SubscriptionTap,
    Schema.Struct({ open: Schema.Literal("short") }),
    Schema.Struct({ open: Schema.Literal("log") }),
    Schema.Struct({
        card: Schema.optional(Schema.String),
        date: Schema.optional(Schema.String),
        kind: Schema.optional(Schema.Literals(["daily", "first_expense", "second_entry"])),
        note: Schema.optional(Schema.String),
        open: Schema.Literal("create"),
    }),
    Schema.Struct({ open: Schema.Literal("installment"), plan: Schema.String }),
    Schema.Struct({ account: Schema.String, open: Schema.Literal("account") }),
    Schema.Struct({
        budget: Schema.String,
        open: Schema.Literal("budget"),
        profile: Schema.optional(Schema.String),
    }),
    Schema.Struct({ month: Schema.String, open: Schema.Literal("recap") }),
    Schema.Struct({
        kind: Schema.optional(Schema.Literal("weekly_recap")),
        open: Schema.Literal("week_recap"),
        week: Schema.String,
    }),
    Schema.Struct({ open: Schema.Literal("pro_setup"), step: ProSetupStep }),
]);
const WalletPushTap = Schema.Struct({
    card: Schema.optional(Schema.String),
    pickCard: Schema.optional(Schema.Boolean),
    walletWrite: Schema.String,
});

export type ReminderTap = typeof ReminderTap.Type;
export type WalletPushTap = typeof WalletPushTap.Type;

export const decodeReminderTap = Schema.decodeUnknownOption(ReminderTap);
export const decodeWalletPushTap = Schema.decodeUnknownOption(WalletPushTap);

/** Budget and shortage warnings count as sent once they fire, so hiding one while the app is open would lose it. */
export function showsWhileOpen(notification: Notification): boolean {
    const open = notification.request.content.data?.open;
    return open === "budget" || open === "short";
}

function chargeTarget(
    db: Database,
    { charge, subscription }: typeof SubscriptionTap.Type,
    notice?: string
): Href | null {
    const landed = getTransactionById(db, charge);
    if (landed !== null && landed.deletedAt === null) {
        return notice && !landed.income && landed.date > new Date()
            ? oriNoticeHref({ kind: "charge", id: charge }, notice)
            : `/transactions/${charge}`;
    }
    const carrier = getTransactionById(db, subscription);
    if (!carrier || carrier.deletedAt !== null || carrier.recurringType === RECURRING_TYPE.none) {
        return null;
    }
    return notice && !carrier.income
        ? oriNoticeHref({ kind: "charge", id: subscription }, notice)
        : `/transactions/${subscription}`;
}

function installmentTarget(db: Database, planId: string): Href | null {
    const entry = readPlans(db, new Date()).find(({ plan }) => plan.id === planId);
    if (entry === undefined) {
        return null;
    }
    return entry.standing.next === null
        ? { params: { planId }, pathname: "/installments/[planId]" }
        : { params: { all: "0", planId }, pathname: "/installments/pay" };
}

/** A budget from another profile, or one deleted since the push, is not here: the list still has something to show. */
function budgetTarget(db: Database, budgetId: string, profile: string | undefined, notice?: string): Href {
    if (profile !== activeProfileId() || !liveBudgetExists(db, budgetId)) {
        return "/balances";
    }
    if (notice) {
        return oriNoticeHref({ kind: "budget", id: budgetId }, notice);
    }
    return budgetId === OVERALL_BUDGET_ID ? "/balances/overall" : `/balances/${budgetId}`;
}

const createTarget = Effect.fn("NotificationTaps.createTarget")(function* createTarget(
    db: Database,
    { card, date, kind, note }: Extract<ReminderTap, { open: "create" }>
) {
    // The notice outlives an entry logged elsewhere. Same test as its scheduling, which ignores future entries.
    if (kind === "first_expense" && (yield* lastLoggedEntry(db, yield* DateTime.nowAsDate)) === null) {
        return "/transactions/first" satisfies Href;
    }
    const account = card ? yield* cardAccount(db, card).pipe(Effect.orElseSucceed(() => null)) : null;
    const params = {
        ...(account && { accountId: account.id, currency: account.currency }),
        ...(date && { date }),
        ...(note && { note }),
    };
    return { params, pathname: "/transactions/create" } satisfies Href;
});

/** The return type keeps the routes literal: inside `Effect.fn` they widen to `string`. */
function openTarget(
    db: Database,
    tap: Exclude<Extract<ReminderTap, { open: string }>, { open: "create" }>,
    notice?: string
): Href | null {
    switch (tap.open) {
        case "short": {
            return notice ? oriNoticeHref({ kind: "short" }, notice) : "/runway";
        }
        case "log": {
            return "/";
        }
        case "installment": {
            return notice
                ? oriNoticeHref({ kind: "installment", id: tap.plan }, notice)
                : installmentTarget(db, tap.plan);
        }
        case "account": {
            return notice && !notice.startsWith(CARD_CLOSE_REMINDER_PREFIX)
                ? oriNoticeHref({ kind: "account", id: tap.account }, notice)
                : `/accounts/${tap.account}`;
        }
        case "budget": {
            return budgetTarget(db, tap.budget, tap.profile, notice);
        }
        case "recap": {
            return { params: { month: tap.month }, pathname: "/recap" };
        }
        case "week_recap": {
            return { params: { week: tap.week }, pathname: "/recap/week" };
        }
        case "pro_setup": {
            return PRO_SETUP_ROUTE[tap.step];
        }
        default: {
            const unhandled: never = tap;
            return unhandled;
        }
    }
}

export const resolveReminderTap = Effect.fn("NotificationTaps.resolveReminder")(function* resolveReminderTap(
    db: Database,
    tap: ReminderTap,
    notice?: string
) {
    if ("subscription" in tap) {
        yield* backfillRecurring(db, tap.subscription);
        return chargeTarget(db, tap, notice);
    }
    if (tap.open === "create") {
        return yield* createTarget(db, tap);
    }
    return openTarget(db, tap, notice);
});

const settleWalletWrites = Effect.fn("NotificationTaps.settleWalletWrites")(function* settleWalletWrites(
    db: Database,
    walletWrite: string,
    mode: "action" | "tap"
) {
    const filed = mode === "tap" ? yield* pendingWriteTxId(db, walletWrite) : null;
    if (filed === null) {
        yield* drainDevicePendingWrites(db, mode === "tap" ? { walletWrite } : undefined).pipe(
            warnAndContinue("[outlayr] pending writes failed to apply")
        );
    }
    yield* fileWaitingPurchases(db).pipe(warnAndContinue("[outlayr] waiting purchases failed to file"));
    return filed ?? (yield* pendingWriteTxId(db, walletWrite));
});

export function pushedDebtHref(debt: NotificationDebt): Href {
    return debt.planId === null
        ? { params: { fromPush: debt.id }, pathname: "/debts/new" }
        : { params: { fromPush: debt.id, planId: debt.planId }, pathname: "/installments/pay" };
}

export const resolveWalletPushTap = Effect.fn("NotificationTaps.resolveWalletPush")(function* resolveWalletPushTap(
    db: Database,
    tap: WalletPushTap
) {
    const txId = yield* settleWalletWrites(db, tap.walletWrite, "tap");
    const pushed = findNotificationDebt(db, tap.walletWrite);
    if (pushed !== null) {
        return pushedDebtHref(pushed);
    }
    const { card, pickCard } = tap;
    const unattached = txId !== null && getTransactionById(db, txId)?.accountId == null;
    const asks = pickCard === true && unattached && (card === undefined || (yield* cardStillAsks(db, card)));
    let target: Href | null = null;
    if (asks) {
        target = "/settings/integrations";
    } else if (txId) {
        target = `/transactions/${txId}`;
    }
    return target;
});

export const settleWalletPushAction = Effect.fn("NotificationTaps.settleWalletPushAction")(
    function* settleWalletPushAction(db: Database, walletWrite: string, action: ChargeAction) {
        if (action === "delete") {
            dismissDeviceWrite(walletWrite);
        }
        const txId = yield* settleWalletWrites(db, walletWrite, "action");
        if (action !== "delete") {
            return;
        }
        yield* dropNotificationDebt(db, walletWrite);
        if (txId !== null) {
            yield* filedThisSession(walletWrite)
                ? transactionsRepo
                      .remove(db, txId)
                      .pipe(Effect.tap(() => Effect.sync(() => trackUsage("item_deleted", { kind: "entry" }))))
                : Effect.logWarning("[outlayr] a deleted charge landed before its dismissal");
        }
    }
);
