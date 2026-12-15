/// <reference types="vite/client" />

// Owns isPro and hasBanking as fed by the RevenueCat webhook route and mirrorSubscriber, against the store's history.
// The model knows only purchases: a refund ends one purchase, never the others that grant the same entitlement.
import rateLimiterTest from "@convex-dev/rate-limiter/test";
import { OFFERS, stripeProductId, TIER_GRANTS } from "@outlayr/money/pro-catalog";
import type { OfferId } from "@outlayr/money/pro-catalog";
import { differs, oracleProperty, pass, useOracleClock, violation } from "@tanstack/oracles";
import type { Observation } from "@tanstack/oracles";
import revenuecatTest from "convex-revenuecat/test";
import { convexTest } from "convex-test";
import fc from "fast-check";
import { vi } from "vite-plus/test";

import { internal } from "../convex/_generated/api";
import schema from "../convex/schema";
import { runEdge } from "./lib/runEdge";
import { hasBanking, isPro } from "./revenuecat";
import { seedAuthUser } from "./test.helpers";

const modules = import.meta.glob("../convex/**/*.ts");
const authority =
    "docs/internals/entitlements.md: Pro is held in trial, renews, ends, grace and lifetime, a refund that revokes access ends Pro at once, and refunding or expiring one grantor keeps what the others grant. docs/internals/guest-purchases.md: signing in moves a guest's purchase to the account. RevenueCat webhook docs: CANCELLATION with CUSTOMER_SUPPORT or a negative price is a refund, and EXPIRATION follows the grace period.";
const limits =
    "Sandbox events for one account and one live anonymous user, Banking enabled, no manual grants. Up to 12 actions after the opening purchase. Terms use 30 or 365 days and trials use 3. REST lists each entitlement's latest unrefunded grantor by effective expiry, including expired grants, with product_identifier, expires_date (null for lifetime) and grace_period_expires_date. All-refunded grants are absent. Subscriptions and non_subscriptions carry store, period_type, unsubscribe_detected_at and refunded_at. Refunds revoke access, excluding Play refunds without revocation. Monthly upgrades assume App Store PRODUCT_CHANGE then RENEWAL with the same original transaction, or Play INITIAL_PURCHASE with a new transaction then EXPIRATION of the old product. No upstream service, aliasing or guest deletion.";

const DAY = 86_400_000;
const START = Date.UTC(2026, 0, 1);
type Owner = "A" | "G";
type Store = "APP_STORE" | "PLAY_STORE" | "STRIPE";
type Plan = OfferId | "trial" | "lifetime";

interface Buy {
    kind: "buy";
    owner: Owner;
    plan: Exclude<Plan, "lifetime">;
    store: Store;
}
type Manage =
    | { kind: "renew" | "refund" | "unsubscribe" | "resubscribe"; target: number }
    | { kind: "billingIssue"; target: number; graceDays: number };
type Action =
    | Buy
    | Manage
    | { kind: "wait"; ms: number }
    | { kind: "sync"; owner: Owner }
    | { kind: "signIn" }
    | { kind: "upgrade" };

interface Purchase {
    id: number;
    owner: Owner;
    plan: Plan;
    store: Store;
    purchased: number;
    expires: number | null;
    trial: boolean;
    transaction: number;
    refunded?: number;
    unsubscribed?: number;
    issue?: number;
    grace?: number;
}

interface Event {
    id: number;
    at: number;
    type: string;
    purchase?: Purchase;
    reason?: "CUSTOMER_SUPPORT" | "BILLING_ERROR" | "UNSUBSCRIBE";
    conversion?: boolean;
    newProduct?: string;
}

interface Step {
    now: number;
    label: string;
    purchases: Purchase[];
    events: Event[];
    guest: boolean;
    sync?: Owner;
}

const period = (plan: Plan) => (plan.endsWith("monthly") ? 30 : 365) * DAY;
const end = (p: Purchase) => p.grace ?? p.expires ?? Infinity;
const active = (p: Purchase, now: number) => p.refunded === undefined && end(p) > now;
const banking = (p: Purchase) => p.plan === "lifetime" || p.plan.startsWith("pro_banking");

function access({ purchases, now }: Step, owner: Owner) {
    const held = purchases.filter((p) => p.owner === owner && active(p, now));
    return owner === "G" ? { pro: held.length > 0 } : { pro: held.length > 0, banking: held.some(banking) };
}

function eligible(p: Purchase, action: Manage, now: number) {
    if (!active(p, now)) {
        return false;
    }
    if (action.kind === "refund") {
        return true;
    }
    if (p.expires === null || (p.grace !== undefined && action.kind !== "renew")) {
        return false;
    }
    return (action.kind === "resubscribe") === (p.unsubscribed !== undefined);
}

function canUpgrade(p: Purchase, now: number) {
    return (
        p.owner === "A" &&
        p.plan === "pro_monthly" &&
        p.store !== "STRIPE" &&
        active(p, now) &&
        p.unsubscribed === undefined &&
        p.grace === undefined
    );
}

// Shrinking can remove a prerequisite. Resolve requests against the purchases still eligible at that step.
function timeline(opening: Buy | "lifetime", actions: Action[]) {
    const steps: Step[] = [];
    let now = START;
    const purchases: Purchase[] = [];
    let guest = true;
    let sequence = 0;
    function emit(label: string, events: Omit<Event, "id" | "at">[], sync?: Owner) {
        steps.push({
            label,
            now,
            purchases: [...purchases],
            guest,
            sync,
            events: events.map((event, index) => ({ ...event, at: now, id: sequence + index + 1 })),
        });
        sequence += events.length;
    }

    for (const action of [opening, ...actions]) {
        const at = now;
        if (action === "lifetime" || action.kind === "buy") {
            const { owner, store, plan } =
                action === "lifetime" ? ({ owner: "A", store: "APP_STORE", plan: "lifetime" } as const) : action;
            if (
                (owner === "G" && (!guest || store === "STRIPE")) ||
                purchases.some((p) => p.owner === owner && active(p, at))
            ) {
                continue;
            }
            const purchase: Purchase = {
                id: purchases.length,
                owner,
                store,
                plan,
                purchased: now,
                transaction: 0,
                trial: plan === "trial",
                expires: plan === "lifetime" ? null : now + (plan === "trial" ? 3 * DAY : period(plan)),
            };
            purchases.push(purchase);
            emit(`buy ${owner} ${plan} ${store}`, [
                { type: plan === "lifetime" ? "NON_RENEWING_PURCHASE" : "INITIAL_PURCHASE", purchase },
            ]);
            continue;
        }
        if (action.kind === "upgrade") {
            const [old] = purchases;
            if (purchases.length !== 1 || !canUpgrade(old, now)) {
                continue;
            }
            const apple = old.store === "APP_STORE";
            const upgraded: Purchase = {
                ...old,
                id: apple ? old.id : purchases.length,
                transaction: apple ? old.transaction + 1 : 0,
                plan: "pro_banking_monthly",
                purchased: now,
                expires: now + 30 * DAY,
            };
            if (apple) {
                emit("product change", [{ type: "PRODUCT_CHANGE", purchase: old, newProduct: product(upgraded) }]);
                purchases[old.id] = upgraded;
                emit("upgrade renewal", [{ type: "RENEWAL", purchase: upgraded }]);
            } else {
                purchases.push(upgraded);
                emit("upgrade purchase", [{ type: "INITIAL_PURCHASE", purchase: upgraded }]);
                const expired = { ...old, expires: now };
                purchases[old.id] = expired;
                emit("old product expires", [{ type: "EXPIRATION", purchase: expired }]);
            }
            continue;
        }
        if (action.kind === "sync") {
            if (guest || action.owner === "A") {
                emit(`sync ${action.owner}`, [], action.owner);
            }
            continue;
        }
        if (action.kind === "signIn") {
            if (guest && purchases.some((p) => p.owner === "G")) {
                for (const p of purchases) {
                    purchases[p.id] = { ...p, owner: "A" };
                }
                guest = false;
                emit("signIn", [{ type: "TRANSFER" }], "A");
            }
            continue;
        }
        if (action.kind === "wait") {
            const after = at + action.ms;
            now = after;
            emit(
                `wait ${action.ms}ms`,
                purchases
                    .filter((p) => active(p, at) && !active(p, after))
                    .map((purchase) => ({ type: "EXPIRATION", purchase }))
            );
            continue;
        }
        const options = purchases.filter((p) => eligible(p, action, at));
        const current = options[action.target % options.length];
        if (!current) {
            continue;
        }
        const purchase = { ...current };
        purchases[purchase.id] = purchase;
        const label = `${action.kind} #${purchase.id}`;
        switch (action.kind) {
            case "renew": {
                purchase.purchased = now;
                purchase.expires = (current.expires ?? now) + period(current.plan);
                purchase.trial = false;
                purchase.transaction += 1;
                purchase.issue = undefined;
                purchase.grace = undefined;
                emit(label, [{ type: "RENEWAL", purchase, conversion: current.trial }]);
                break;
            }
            case "refund": {
                purchase.refunded = now;
                emit(label, [{ type: "CANCELLATION", purchase, reason: "CUSTOMER_SUPPORT" }]);
                break;
            }
            case "unsubscribe": {
                purchase.unsubscribed = now;
                emit(label, [{ type: "CANCELLATION", purchase, reason: "UNSUBSCRIBE" }]);
                break;
            }
            case "resubscribe": {
                purchase.unsubscribed = undefined;
                emit(label, [{ type: "UNCANCELLATION", purchase }]);
                break;
            }
            case "billingIssue": {
                purchase.issue = now;
                purchase.grace = end(current) + action.graceDays * DAY;
                emit(`${label} ${action.graceDays}d`, [
                    { type: "BILLING_ISSUE", purchase },
                    { type: "CANCELLATION", purchase, reason: "BILLING_ERROR" },
                ]);
                break;
            }
            default: {
                action satisfies never;
            }
        }
    }
    return steps;
}

const date = (ms?: number | null) => (ms == null ? null : new Date(ms).toISOString());
const transaction = (p: Purchase) => `tx-${p.id}-${p.transaction}`;

function entitlement(p?: Purchase) {
    return (
        p && {
            product_identifier: product(p),
            purchase_date: date(p.purchased),
            expires_date: date(p.expires),
            grace_period_expires_date: date(p.grace),
        }
    );
}
function receipt(p: Purchase) {
    return {
        store: p.store.toLowerCase(),
        store_transaction_id: transaction(p),
        is_sandbox: true,
        period_type: p.trial ? "trial" : "normal",
        purchase_date: date(p.purchased),
        expires_date: date(p.expires),
        unsubscribe_detected_at: date(p.unsubscribed),
        refunded_at: date(p.refunded),
        billing_issues_detected_at: date(p.issue),
        grace_period_expires_date: date(p.grace),
    };
}
function subscriber(step: Step, owner: Owner) {
    const owned = step.purchases.filter((p) => p.owner === owner);
    const grantors = owned.filter((p) => p.refunded === undefined).sort((a, b) => end(b) - end(a));
    return {
        entitlements: { pro: entitlement(grantors[0]), banking: entitlement(grantors.find(banking)) },
        subscriptions: Object.fromEntries(owned.filter((p) => p.expires !== null).map((p) => [product(p), receipt(p)])),
        non_subscriptions: Object.fromEntries(
            owned.filter((p) => p.expires === null).map((p) => [product(p), [{ ...receipt(p), id: transaction(p) }]])
        ),
    };
}

function product(p: Purchase) {
    if (p.plan === "lifetime") {
        return "com.tryoutlayr.app.pro.lifetime";
    }
    const offer = p.plan === "trial" ? "pro_annual" : p.plan;
    if (p.store === "STRIPE") {
        return stripeProductId(offer);
    }
    if (p.store === "PLAY_STORE") {
        return OFFERS[offer].playProduct;
    }
    return p.plan === "trial" ? "com.tryoutlayr.app.pro.v2.annual.trial3d" : OFFERS[offer].storeProduct;
}

function payload(event: Event, ids: Record<Owner, string>) {
    const base = { id: `event-${event.id}`, type: event.type, event_timestamp_ms: event.at, environment: "SANDBOX" };
    const p = event.purchase;
    if (!p) {
        return { ...base, transferred_from: [ids.G], transferred_to: [ids.A] };
    }
    const tier = p.plan === "lifetime" ? "pro_banking" : OFFERS[p.plan === "trial" ? "pro_annual" : p.plan].tier;
    return {
        ...base,
        app_user_id: ids[p.owner],
        product_id: product(p),
        new_product_id: event.newProduct,
        entitlement_ids: TIER_GRANTS[tier],
        store: p.store,
        period_type: p.trial ? "TRIAL" : "NORMAL",
        purchased_at_ms: p.purchased,
        expiration_at_ms: p.expires ?? undefined,
        grace_period_expiration_at_ms: p.grace,
        transaction_id: transaction(p),
        original_transaction_id: transaction({ ...p, transaction: 0 }),
        is_trial_conversion: event.conversion,
        // The component also reads a negative price as a refund, so odd purchases are refunded that way.
        ...(event.reason === "CUSTOMER_SUPPORT" && p.id % 2 === 1 ? { price: -1 } : { cancel_reason: event.reason }),
    };
}

const plans = fc.constantFrom("pro_monthly", "pro_annual", "trial", "pro_banking_monthly", "pro_banking_annual");
const buy: fc.Arbitrary<Buy> = fc.oneof(
    fc.record({
        kind: fc.constant("buy"),
        owner: fc.constant("A"),
        plan: plans,
        store: fc.constantFrom("APP_STORE", "PLAY_STORE", "STRIPE"),
    }),
    fc.record({
        kind: fc.constant("buy"),
        owner: fc.constant("G"),
        plan: plans,
        store: fc.constantFrom("APP_STORE", "PLAY_STORE"),
    })
);
const target = fc.integer({ min: 0, max: 2 });
const action: fc.Arbitrary<Action> = fc.oneof(
    buy,
    fc.record({ kind: fc.constantFrom("signIn", "upgrade") }),
    fc.record({ kind: fc.constant("sync"), owner: fc.constantFrom("A", "G") }),
    fc.record({ kind: fc.constantFrom("renew", "unsubscribe", "resubscribe", "refund"), target }),
    fc.record({ kind: fc.constant("billingIssue"), target, graceDays: fc.integer({ min: 1, max: 14 }) }),
    fc.record({
        kind: fc.constant("wait"),
        ms: fc.oneof(fc.constantFrom(DAY, 3 * DAY, 30 * DAY, 365 * DAY), fc.integer({ min: 1, max: 400 * DAY })),
    })
);
const opening = fc.oneof(buy, buy, buy, fc.constant("lifetime"));
const actions = fc.array(action, { maxLength: 12 });
const ordered = fc.record({ opening, actions });
type Draw<T> = T extends fc.Arbitrary<infer Value> ? Value : never;
type History = Draw<typeof ordered>;
const campaign = { bases: 1, fixedSeeds: [1], runs: 15 };

const monthly: Buy = { kind: "buy", owner: "A", plan: "pro_monthly", store: "APP_STORE" };
const annual: Buy = { ...monthly, store: "PLAY_STORE", plan: "pro_banking_annual" };
const guestPurchase: Buy = { ...monthly, owner: "G", store: "PLAY_STORE" };
const renew = { kind: "renew", target: 0 } as const;
const refund = { kind: "refund", target: 0 } as const;
const unsubscribe = { kind: "unsubscribe", target: 0 } as const;
const signIn = { kind: "signIn" } as const;
const wait = (days: number): Action => ({ kind: "wait", ms: days * DAY });
const billingIssue = { kind: "billingIssue", graceDays: 3, target: 0 } as const;
const grace: Action[] = [wait(29), billingIssue, wait(2)];

function example(name: string, first: History["opening"], rest: Action[], ...also: string[]) {
    return { name, enters: [name, ...also], build: (): History => ({ opening: first, actions: rest }) };
}
const transferredRefund = {
    name: "monthly Pro survives a transferred annual refund",
    history: {
        opening: { ...monthly, owner: "G", plan: "pro_banking_annual" },
        actions: [monthly, signIn, refund],
    } satisfies History,
};
const inverseSplit = {
    name: "monthly Pro and Banking survive a transferred plain annual refund",
    history: {
        opening: { ...monthly, plan: "pro_banking_monthly" },
        actions: [{ ...guestPurchase, plan: "pro_annual" }, signIn, { ...refund, target: 1 }],
    } satisfies History,
};
const fixed = [transferredRefund, inverseSplit].map((entry) => ({ ...entry, enters: [entry.name] }));
const graceAfterTransfer = "grace after transfer survives refund";
const examples = [
    example(graceAfterTransfer, monthly, [
        { ...guestPurchase, plan: "pro_annual" },
        signIn,
        wait(29),
        billingIssue,
        { ...refund, target: 1 },
        wait(2),
    ]),
    example("trial conversion", { ...monthly, plan: "trial" }, [renew, wait(3)]),
    example("monthly renewal", monthly, [renew, wait(30)], "plain Pro", "App Store"),
    example("yearly renewal", annual, [renew, wait(365)], "Banking", "Play Store"),
    example("unsubscribe and lapse", monthly, [unsubscribe, wait(30)]),
    example("resubscribe", annual, [unsubscribe, { kind: "resubscribe", target: 0 }, renew]),
    example("active refund", { ...monthly, store: "STRIPE" }, [refund]),
    example("lifetime refund", "lifetime", [refund]),
    example("lifetime survives", "lifetime", [guestPurchase, signIn, { kind: "refund", target: 1 }]),
    example("grace lapse", monthly, [...grace, wait(2)], "inside grace"),
    example("grace recovery", monthly, [...grace, renew, wait(3)]),
    example("guest claim", guestPurchase, [signIn]),
    example("live guest refund", guestPurchase, [refund]),
    example("App Store upgrade", monthly, [wait(1), { kind: "upgrade" }]),
    example("Play upgrade", { ...monthly, store: "PLAY_STORE" }, [wait(1), { kind: "upgrade" }]),
    example("grace survives refund", monthly, [...grace, { ...annual, owner: "G" }, signIn, { ...refund, target: 1 }]),
];

function* upgrades(previous: Step | undefined, step: Step, event: Event, p: Purchase) {
    if (previous && access(step, "A").banking && access(previous, "A").pro) {
        if (event.type === "RENEWAL" && previous.events[0]?.type === "PRODUCT_CHANGE") {
            yield "App Store upgrade";
        }
        if (
            event.type === "EXPIRATION" &&
            previous.events[0]?.type === "INITIAL_PURCHASE" &&
            access(previous, "A").banking &&
            p.store === "PLAY_STORE" &&
            !banking(p)
        ) {
            yield "Play upgrade";
        }
    }
}

function* refundStates(steps: Step[], index: number, p: Purchase) {
    const step = steps[index];
    const previous = steps[index - 1];
    yield p.expires === null ? "lifetime refund" : "active refund";
    if (p.owner === "G" && step.guest && !access(step, "G").pro) {
        yield "live guest refund";
    }
    const next = steps[index + 1];
    const monthlyGrant = previous?.events.find((event) => event.type === "BILLING_ISSUE")?.purchase;
    if (
        p.plan === "pro_annual" &&
        p.owner === "A" &&
        steps.some((one) => one.purchases[p.id]?.owner === "G") &&
        monthlyGrant?.owner === "A" &&
        monthlyGrant.plan === "pro_monthly" &&
        monthlyGrant.expires !== null &&
        step.now < monthlyGrant.expires &&
        next?.now >= monthlyGrant.expires &&
        active(monthlyGrant, next.now)
    ) {
        yield graceAfterTransfer;
    }
    if (previous?.label === "signIn" && steps[index - 2]?.purchases[p.id]?.owner === "G") {
        const survivor = step.purchases.find((one) => one.owner === "A" && active(one, step.now));
        if (survivor?.grace && survivor.expires !== null && survivor.expires <= step.now) {
            yield "grace survives refund";
        } else if (survivor?.plan === "pro_monthly" && p.plan === "pro_banking_annual") {
            yield transferredRefund.name;
        } else if (survivor?.plan === "pro_banking_monthly" && p.plan === "pro_annual") {
            yield inverseSplit.name;
        }
    }
    if (
        p.expires !== null &&
        step.purchases.some((one) => one.owner === p.owner && one.expires === null && one.refunded === undefined)
    ) {
        yield "lifetime survives";
    }
}

function* reached(steps: Step[]) {
    for (const [index, step] of steps.entries()) {
        const previous = steps[index - 1];
        if (
            step.purchases.some(
                (p) =>
                    p.expires !== null && p.expires <= step.now && (p.grace ?? 0) > step.now && p.refunded === undefined
            )
        ) {
            yield "inside grace";
        }
        for (const event of step.events) {
            const p = event.purchase;
            if (!p) {
                if (previous && !access(previous, "A").pro && access(previous, "G").pro && access(step, "A").pro) {
                    yield "guest claim";
                }
                continue;
            }
            if (event.type === "INITIAL_PURCHASE" && p.owner === "A") {
                yield access(step, "A").banking ? "Banking" : "plain Pro";
                if (p.store !== "STRIPE") {
                    yield p.store === "APP_STORE" ? "App Store" : "Play Store";
                }
            }
            yield* upgrades(previous, step, event, p);
            if (event.type === "RENEWAL") {
                if (event.conversion) {
                    yield "trial conversion";
                } else {
                    yield p.plan.endsWith("monthly") ? "monthly renewal" : "yearly renewal";
                }
                if (previous?.purchases[p.id]?.grace !== undefined) {
                    yield "grace recovery";
                }
            }
            if (event.type === "UNCANCELLATION") {
                yield "resubscribe";
            }
            if (event.type === "EXPIRATION" && p.unsubscribed !== undefined) {
                yield "unsubscribe and lapse";
            }
            if (event.type === "EXPIRATION" && p.grace !== undefined) {
                yield "grace lapse";
            }
            if (event.reason === "CUSTOMER_SUPPORT") {
                yield* refundStates(steps, index, p);
            }
        }
    }
}

const scheduled = fc.record({
    opening,
    actions,
    delivery: fc.array(fc.array(fc.integer({ min: 0, max: 25 }), { maxLength: 2 }), { maxLength: 26 }),
});
type Scheduled = Draw<typeof scheduled>;

function repairs(history: Scheduled) {
    const steps = timeline(history.opening, history.actions);
    const last = steps[steps.length - 1];
    const checkpoints: Step[] = [];
    let pending: Event[] = [];
    function flush(step: Step, owner: Owner) {
        const events = pending
            .flatMap((event) => (history.delivery[event.id - 1] ?? [event.id]).map((rank) => ({ event, rank })))
            .sort((a, b) => a.rank - b.rank)
            .map(({ event }) => event);
        checkpoints.push({ ...step, events, sync: owner });
        pending = [];
    }
    for (const step of steps) {
        pending.push(...step.events);
        if (step.sync) {
            flush(step, step.sync);
        }
    }
    flush({ ...last, label: "final sync A" }, "A");
    if (last.guest) {
        flush({ ...last, label: "final sync G" }, "G");
    }
    return checkpoints;
}

type Law = "L1" | "L2";
function owners(step: Step, law: Law): Owner[] {
    if (law === "L2" && step.sync) {
        return [step.sync];
    }
    return step.guest || step.label === "signIn" ? ["A", "G"] : ["A"];
}
function observations(index: number, step: Step, owner: Owner, accessAtStep: ReturnType<typeof access>) {
    const at = `${index} ${step.label} → ${owner}`;
    const rows = [{ checkpoint: `pro at ${at}`, value: accessAtStep.pro }];
    if (accessAtStep.banking !== undefined) {
        rows.push({ checkpoint: `banking at ${at}`, value: accessAtStep.banking });
    }
    return rows;
}
const model = (law: Law) => (steps: Step[]) =>
    steps.flatMap((step, index) =>
        owners(step, law).flatMap((owner) => observations(index, step, owner, access(step, owner)))
    );

type Observe = (checkpoint: string, value: unknown) => void;
const driver =
    (law: Law, fault?: "ignore refund" | "skip sync" | "grant banking" | "lose claim" | "store down") =>
    async (steps: Step[], observe: Observe) => {
        const clock = useOracleClock();
        vi.stubEnv("BANKING_ENTITLEMENT", "true");
        vi.stubEnv("PRO_ACCOUNTS", "");
        vi.stubEnv("REVENUECAT_SECRET_KEY", "oracle-key");
        const errors = vi.spyOn(console, "error");
        try {
            vi.setSystemTime(START);
            const t = convexTest(schema, modules);
            rateLimiterTest.register(t);
            revenuecatTest.register(t);
            const ids = { A: (await seedAuthUser(t)).userId, G: (await seedAuthUser(t, { guest: true })).userId };
            const observeAccess = async (index: number, step: Step) => {
                for (const owner of owners(step, law)) {
                    const id = ids[owner];
                    const value = await t.run(async (ctx) => {
                        const pro = await runEdge(isPro(ctx, id));
                        if (owner === "G") {
                            return { pro };
                        }
                        return { pro, banking: fault === "grant banking" ? pro : await runEdge(hasBanking(ctx, id)) };
                    });
                    for (const row of observations(index, step, owner, value)) {
                        observe(row.checkpoint, row.value);
                    }
                }
            };
            const customers: Owner[] = ["A", "G"];
            for (const [index, step] of steps.entries()) {
                vi.setSystemTime(step.now);
                const reads = new Set<Owner>();
                const unexpected: string[] = [];
                vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
                    const request = new Request(input, init);
                    const owner = customers.find(
                        (key) =>
                            request.url === `https://api.revenuecat.com/v1/subscribers/${encodeURIComponent(ids[key])}`
                    );
                    if (request.method !== "GET" || !owner) {
                        unexpected.push(`${request.method} ${request.url}`);
                        return new Response(null, { status: 500 });
                    }
                    reads.add(owner);
                    return fault === "store down"
                        ? new Response(null, { status: 500 })
                        : Response.json({ subscriber: subscriber(step, owner) });
                });
                for (const event of step.events) {
                    if (
                        (fault === "ignore refund" && event.reason === "CUSTOMER_SUPPORT") ||
                        (fault === "lose claim" && event.type === "TRANSFER")
                    ) {
                        continue;
                    }
                    const response = await t.fetch("/webhooks/revenuecat", {
                        body: JSON.stringify({ api_version: "1.0", event: payload(event, ids) }),
                        headers: { Authorization: `Bearer ${process.env.REVENUECAT_WEBHOOK_AUTH}` },
                        method: "POST",
                    });
                    if (!response.ok) {
                        throw new Error(`${index} ${event.type} returned ${response.status} ${await response.text()}`);
                    }
                }
                if (step.sync && fault !== "skip sync" && fault !== "lose claim" && fault !== "ignore refund") {
                    await t.mutation(internal.revenuecat.mirrorSubscriber, {
                        appUserId: ids[step.sync],
                        subscriber: JSON.stringify(subscriber(step, step.sync)),
                    });
                }
                if (law === "L2") {
                    await observeAccess(index, step);
                }
                await t.finishAllScheduledFunctions(vi.runAllTimers, 20);
                vi.setSystemTime(step.now);
                if (unexpected.length > 0 || errors.mock.calls.length > 0) {
                    throw new Error(
                        `Unexpected upstream or scheduled error at ${step.label}: ${unexpected.join(", ")} ${errors.mock.calls.flat().join(" ")}`
                    );
                }
                if (
                    law === "L1" &&
                    step.events.some((event) => event.reason === "CUSTOMER_SUPPORT" && event.purchase?.owner === "G") &&
                    !reads.has("G")
                ) {
                    throw new Error("Missing store read for live guest refund");
                }
                if (step.events.length === 1 && step.events[0].type === "TRANSFER" && reads.size > 0) {
                    throw new Error("Unexpected store read on transfer");
                }
                if (fault === "store down" && step.label === "refund #0" && !reads.has("A")) {
                    throw new Error("Store outage was not exercised");
                }
                if (law === "L1") {
                    await observeAccess(index, step);
                }
            }
        } catch (error) {
            observe("backend error", String(error));
        } finally {
            errors.mockRestore();
            vi.unstubAllGlobals();
            clock.release();
            vi.unstubAllEnvs();
        }
    };

const check = (law: Law) => (_plan: Step[], trace: readonly Observation[], expected: Observation[]) => {
    const error = trace.find((row) => row.checkpoint === "backend error");
    if (error) {
        return violation("backend error", String(error.value), "backend");
    }
    for (const [index, owed] of expected.entries()) {
        const actual = trace[index];
        if (actual?.checkpoint !== owed.checkpoint) {
            return violation("checkpoints", `expected ${owed.checkpoint}, observed ${actual?.checkpoint}`, "backend");
        }
        const failure = differs(owed.checkpoint, law, actual.value, owed.value, owed.checkpoint);
        if (failure) {
            return failure;
        }
    }
    return differs("checkpoints", law, trace.length, expected.length) ?? pass;
};

oracleProperty<History, Observation[], Step[]>({
    id: "entitlement.ordered",
    owns: [
        "convex/http.ts#ingest",
        "confect/revenuecat.impl.ts#reconcileFromStore",
        "confect/revenuecat.impl.ts#mirrorSubscriber",
        "confect/revenuecat.ts#isPro",
        "confect/revenuecat.ts#hasBanking",
    ],
    law: {
        authority,
        limits: `${limits} L1 assumes a reachable store. The stub returns the store state at the end of each step, so a slow read racing a later revocation is not modeled.`,
        statement:
            "With webhooks delivered once in order and scheduled work finished, account Pro and Banking and guest Pro match active purchases after every step, including the guest losing Pro on sign-in.",
    },
    histories: {
        ...campaign,
        arbitrary: ordered,
        states: examples.flatMap((entry) => entry.enters),
        measured: fixed.map((entry) => entry.name),
        constructed: examples,
        fixed,
    },
    resolve: (history) => timeline(history.opening, history.actions),
    reached,
    model: model("L1"),
    driver: driver("L1"),
    check: check("L1"),
    calibrations: [
        {
            name: "entitlement survives a refund",
            law: "L1",
            difference: "pro at 1 refund #0 → A",
            history: { constructed: "active refund" },
            driver: driver("L1", "ignore refund"),
        },
        {
            name: "banking granted by plain Pro",
            law: "L1",
            difference: "banking at 0 buy A pro_monthly APP_STORE → A",
            history: { constructed: "monthly renewal" },
            driver: driver("L1", "grant banking"),
        },
        {
            name: "guest purchase not carried to the account",
            law: "L1",
            difference: "pro at 1 signIn → A",
            history: { constructed: "guest claim" },
            driver: driver("L1", "lose claim"),
        },
        {
            name: "reconcile skipped after transferred annual refund",
            law: "L1",
            difference: "pro at 3 refund #0 → A",
            history: { fixed: transferredRefund.name },
            driver: driver("L1", "store down"),
        },
        {
            name: "lifetime lost when a refunded subscription is revoked",
            law: "L1",
            difference: "pro at 3 refund #1 → A",
            history: { constructed: "lifetime survives" },
            corrupt: (trace) =>
                trace.map((row) => (row.checkpoint === "pro at 3 refund #1 → A" ? { ...row, value: false } : row)),
        },
    ],
});

oracleProperty<Scheduled, Observation[], Step[]>({
    id: "entitlement.repair",
    owns: [
        "confect/revenuecat.impl.ts#mirrorSubscriber",
        "confect/revenuecat.ts#isPro",
        "confect/revenuecat.ts#hasBanking",
    ],
    law: {
        authority: `${authority} A fresh store snapshot supersedes webhook delivery history.`,
        limits: `${limits} Events are delivered zero to two times before each sync. Only the synced owner is checked.`,
        statement:
            "For every delivery schedule, after each store sync the owner's Pro and the account's Banking when synced match the store's unrefunded active purchases.",
    },
    histories: {
        ...campaign,
        arbitrary: scheduled,
        states: ["out of order", "duplicate", "dropped refund"],
        constructed: [
            {
                name: "late purchase",
                enters: ["out of order", "duplicate"],
                build: () => ({ opening: monthly, actions: [refund], delivery: [[2, 2], [1]] }),
            },
            {
                name: "missed refund",
                enters: ["dropped refund"],
                build: () => ({ opening: annual, actions: [refund], delivery: [[0], []] }),
            },
        ],
    },
    resolve: repairs,
    *reached(steps) {
        for (const step of steps) {
            const ids = step.events.map((event) => event.id);
            if (ids.some((id, i) => id < ids[i - 1])) {
                yield "out of order";
            }
            if (new Set(ids).size < ids.length) {
                yield "duplicate";
            }
            if (
                step.purchases.some(
                    (p) =>
                        p.owner === step.sync &&
                        p.refunded !== undefined &&
                        !steps.some((other) =>
                            other.events.some(
                                (event) => event.reason === "CUSTOMER_SUPPORT" && event.purchase?.id === p.id
                            )
                        )
                )
            ) {
                yield "dropped refund";
            }
        }
    },
    model: model("L2"),
    driver: driver("L2"),
    check: check("L2"),
    calibrations: [
        {
            name: "missed refund survives sync",
            law: "L2",
            difference: "pro at 0 final sync A → A",
            history: { constructed: "missed refund" },
            driver: driver("L2", "skip sync"),
        },
    ],
});
