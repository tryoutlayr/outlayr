import { calculateRateLimit, DAY, HOUR, RateLimiter } from "@convex-dev/rate-limiter";
import type { RateLimitConfig } from "@convex-dev/rate-limiter";
import { FREE_CAPTURES } from "@outlayr/money/capture-allowance";
import { ledgerZoneName, monthWindow, zoneOffsets } from "@outlayr/money/ledger-zone";
import type { UserIdentity } from "convex/server";
import { ConvexError } from "convex/values";

import { components, internal } from "../../convex/_generated/api";
import type { Doc } from "../../convex/_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../../convex/_generated/server";
import type { SyncEntries } from "../limits.spec";
import type { CaptureAdmission, CaptureAttempt } from "../receiptScan.spec";

type Caller = Pick<UserIdentity, "subject" | "tokenIdentifier">;
type Month = Doc<"captureMonths">;

export const RETRY_MS = 7 * DAY;
// A realtime take can spend its credit for one hour, then still needs time to finish parsing.
const RESERVATION_MS = HOUR + 5 * 60_000;

// Read-only after migration. The original bucket held 10, then 30 with a separate allowance cap.
export const FREE_CAPTURE_CONFIG = { kind: "fixed window", period: 30 * DAY, rate: 30 } satisfies RateLimitConfig;
export const captureLimiter = new RateLimiter(components.rateLimiter, { capturesFree: FREE_CAPTURE_CONFIG });

async function legacyUsage(ctx: QueryCtx, caller: Caller, startsAt: number, now: number) {
    const stored = await captureLimiter.getValue(ctx, "capturesFree", { key: caller.tokenIdentifier });
    // A window crossing the first cannot tell which side its attempts were on.
    if (stored.ts < startsAt || stored.ts > now) {
        return 0;
    }
    const { value } = calculateRateLimit(stored, FREE_CAPTURE_CONFIG, now);
    return Math.min(FREE_CAPTURES, (value < 10 ? 10 : FREE_CAPTURE_CONFIG.rate) - value);
}

async function ledgerZone(ctx: QueryCtx, userId: string) {
    const setting = (key: string) =>
        ctx.db
            .query("appMeta")
            .withIndex("by_user_and_key", (q) => q.eq("userId", userId).eq("key", key))
            .unique();
    const [home, device] = await Promise.all([setting("homeTimeZone"), setting("timeZone")]);
    return ledgerZoneName(home?.value ?? null, device?.value ?? null) ?? "UTC";
}

export async function readMonth(ctx: QueryCtx, caller: Caller, now: number) {
    const userId = caller.subject;
    const last = await ctx.db
        .query("captureMonths")
        .withIndex("by_userId", (q) => q.eq("userId", userId))
        .order("desc")
        .first();
    if (last && now < last.resetsAt) {
        return last;
    }
    const timeZone = await ledgerZone(ctx, userId);
    const offset = zoneOffsets(timeZone) ?? (() => 0);
    // Heading west across the date line can put the new zone back in the month we just closed.
    const local = monthWindow(now, offset, 1, 0);
    const window = last && local.end - last.resetsAt < 2 * DAY ? monthWindow(now, offset, 1, -1) : local;
    const startsAt = last && Math.abs(window.start - last.resetsAt) < 2 * DAY ? last.resetsAt : window.start;
    const legacyUsed = last ? 0 : await legacyUsage(ctx, caller, startsAt, now);
    return { _id: null, closed: false, legacyUsed, resetsAt: window.end, startsAt, timeZone, used: legacyUsed, userId };
}

async function pinMonth(ctx: MutationCtx, caller: Caller, now: number) {
    const month = await readMonth(ctx, caller, now);
    if (month._id !== null) {
        return month;
    }
    const { _id, ...fields } = month;
    const monthId = await ctx.db.insert("captureMonths", fields);
    // Invalidate subscribed queries at the boundary even if nobody files another entry.
    await ctx.scheduler.runAt(month.resetsAt, internal.limits.closeMonth, { monthId });
    return { ...fields, _id: monthId };
}

export const snapshot = ({
    resetsAt,
    startsAt,
    timeZone,
    used,
}: Pick<Month, "resetsAt" | "startsAt" | "timeZone" | "used">) => ({ resetsAt, startsAt, timeZone, used });

const validId = (id: string) => id.length > 0 && id.length <= 128;

function operation(ctx: QueryCtx, userId: string, operationId: string) {
    return ctx.db
        .query("captureOperations")
        .withIndex("by_userId_and_operationId", (q) => q.eq("userId", userId).eq("operationId", operationId))
        .unique();
}

async function record(
    ctx: MutationCtx,
    userId: string,
    operationId: string,
    filedAt: number,
    resetsAt: number,
    now: number
) {
    const existing = await operation(ctx, userId, operationId);
    if (existing) {
        if (existing.expiresAt > now) {
            return 0;
        }
        await ctx.db.delete(existing._id);
    }
    await ctx.db.insert("captureOperations", { expiresAt: resetsAt + RETRY_MS, filedAt, operationId, userId });
    return 1;
}

export async function syncEntries(ctx: MutationCtx, caller: Caller, args: typeof SyncEntries.Type, now: number) {
    const { legacy, operations } = args;
    if (
        operations.length > 100 ||
        operations.some(({ id, filedAt }) => !validId(id) || !Number.isSafeInteger(filedAt)) ||
        (legacy && (!Number.isSafeInteger(legacy.used) || legacy.used < 0 || !Number.isSafeInteger(legacy.at)))
    ) {
        throw new ConvexError("Invalid automatic entries");
    }
    if (operations.length) {
        const result = await captureLimiter.limit(ctx, "automaticEntryWrites", {
            config: { kind: "token bucket", capacity: 200, period: DAY, rate: 100 },
            count: operations.length,
            key: caller.tokenIdentifier,
        });
        if (!result.ok) {
            throw new ConvexError("Too many automatic entries");
        }
    }
    const month = await pinMonth(ctx, caller, now);
    // Keep the one-time baseline separate. A late migration must not swallow new, identified entries.
    const legacyUsed =
        legacy && legacy.at >= month.startsAt && legacy.at <= now
            ? Math.max(month.legacyUsed, Math.min(legacy.used, FREE_CAPTURES))
            : month.legacyUsed;
    const batch = new Map(operations.map(({ filedAt, id }) => [id, filedAt]));
    const added = await Promise.all(
        Array.from(batch, async ([id, filedAt]) => {
            if (filedAt >= month.startsAt) {
                return await record(ctx, caller.subject, `alert:${id}`, Math.min(filedAt, now), month.resetsAt, now);
            }
            if (now < month.startsAt + RETRY_MS && filedAt >= month.startsAt - 33 * DAY) {
                // Retain last month's delayed IDs for retries, without borrowing from the new month.
                await record(ctx, caller.subject, `alert:${id}`, filedAt, month.startsAt, now);
            }
            return 0;
        })
    );
    const used = month.used + legacyUsed - month.legacyUsed + added.filter(Boolean).length;
    if (used !== month.used) {
        await ctx.db.patch(month._id, { legacyUsed, used });
    }
    return snapshot({ ...month, used });
}

export async function reserve(
    ctx: MutationCtx,
    caller: Caller,
    attempt: CaptureAttempt,
    now: number
): Promise<typeof CaptureAdmission.Type> {
    const userId = caller.subject;
    const operationId = attempt.captureId ? `ai:${attempt.captureId}` : `legacy:${attempt.attemptId}`;
    const previous = await operation(ctx, userId, operationId);
    if (previous && previous.expiresAt > now) {
        // A retained ID prevents duplicate debits. Only a live take may reuse it for provider work.
        return now - previous.filedAt < RESERVATION_MS ? "ok" : "rateLimited";
    }
    const month = await pinMonth(ctx, caller, now);
    const pending = await ctx.db
        .query("captureReservations")
        .withIndex("by_monthId_and_expiresAt", (q) => q.eq("monthId", month._id).gt("expiresAt", now))
        .collect();
    const held = new Set(pending.map((row) => row.operationId));
    if (!held.has(operationId) && month.used + held.size >= FREE_CAPTURES) {
        return "notEntitled";
    }
    // Each attempt owns its release. Concurrent retries share one slot until any one succeeds.
    await ctx.db.insert("captureReservations", {
        attemptId: attempt.attemptId,
        expiresAt: now + RESERVATION_MS,
        monthId: month._id,
        operationId,
        userId,
    });
    return "ok";
}

export async function settle(ctx: MutationCtx, attemptId: string, confirmed: boolean, now: number) {
    const held = await ctx.db
        .query("captureReservations")
        .withIndex("by_attemptId", (q) => q.eq("attemptId", attemptId))
        .unique();
    if (!held) {
        return;
    }
    await ctx.db.delete(held._id);
    if (!confirmed || held.expiresAt <= now) {
        return;
    }
    const month = await ctx.db.get(held.monthId);
    if (!month) {
        return;
    }
    const added = await record(ctx, held.userId, held.operationId, held._creationTime, month.resetsAt, now);
    if (added) {
        // Old phones also count successful AI locally. Their later migration overlaps these untagged calls.
        const legacyUsed = month.legacyUsed + (held.operationId.startsWith("legacy:") ? added : 0);
        await ctx.db.patch(month._id, { legacyUsed, used: month.used + added });
    }
    const siblings = await ctx.db
        .query("captureReservations")
        .withIndex("by_monthId_and_expiresAt", (q) => q.eq("monthId", month._id).gt("expiresAt", now))
        .collect();
    await Promise.all(
        siblings.filter((row) => row.operationId === held.operationId).map((row) => ctx.db.delete(row._id))
    );
}
