# Pro entitlement

What a buyer holds and what moves it. The backend decides from the RevenueCat mirror: `isPro` and `hasBanking` in `packages/backend/confect/revenuecat.ts`, fed by the webhook and by `mirrorSubscriber` whenever a device, the web app or a referral asks the store.

`packages/backend/confect/entitlement.oracle.test.ts` drives random event sequences through the real webhook route and store sync and checks `isPro` and `hasBanking` against a model of what the store holds. Change a transition here and there together.

## One purchase

These are the purchase's states, not the plan page's labels. `proTermOf` in `packages/backend/confect/proTerm.ts` reads `ended` while the store still lists the expired entitlement and `none` once it drops it, and keeps showing `trial` or `renews` through grace.

```mermaid
stateDiagram-v2
    [*] --> free
    free --> trial: buy yearly with a trial
    free --> renews: buy monthly or yearly
    free --> renews: restore finds a receipt
    trial --> renews: trial converts
    renews --> renews: renewal
    trial --> ends: unsubscribe
    renews --> ends: unsubscribe
    ends --> renews: resubscribe
    renews --> grace: billing issue
    grace --> renews: payment recovered
    grace --> free: grace runs out
    ends --> free: expiry
    trial --> free: refund that revokes
    renews --> free: refund that revokes
    ends --> free: refund that revokes
    [*] --> lifetime: bought before lifetime went off sale
    lifetime --> free: refund that revokes
```

- Pro is held in `trial`, `renews`, `ends`, `grace` and `lifetime`. A refund that revokes access ends Pro at once, not at the period's end. Google Play can refund without revoking; the store's answer decides.
- Two grantors can overlap, such as a referral month on top of a subscription, a guest's purchase claimed by an account that already pays, or a lifetime Pro with the bank sync add-on. Refunding or expiring one keeps what the others grant.
- Bank sync is a second entitlement on the same states, granted by the Pro + Banking products, the legacy products that predate the split and the off-sale bank sync add-on (`productGrantsBanking` in `packages/money/src/pro-catalog.ts`). Upgrading from Pro to Pro + Banking replaces the subscription in the same store, so a buyer whose Pro came from another store, or who holds lifetime, is shown their plan instead of the upgrade (`paywallModeOf` in `apps/native/src/screens/paywall/sale-state.ts`).

## Who holds it

```mermaid
stateDiagram-v2
    [*] --> signed_out
    signed_out --> guest: buy or restore on a phone
    guest --> account: sign in, then the device's claim sync
    signed_out --> account: sign in
    account --> account: buy on iOS, Android or the web
    account --> signed_out: sign out, Pro stays with the account
```

- A guest exists only on a phone; the web sells only to an account. The claim reaches the backend as a TRANSFER webhook, the device's store sync, or both. See [Guest purchases](./guest-purchases.md) for the hand-off and its traps.
- The store does not matter to the backend. Pro bought on iOS unlocks the web app and Android once the account is signed in there, and the web checkout answers `alreadyPro` to anyone held, whichever store billed them. Only the store that sold a subscription can manage, upgrade or refund it.

## Traps

- RevenueCat's REST payload names one product per entitlement, the one with the latest expiry, and `convex-revenuecat` rebuilds each subscription's entitlements from it on a store sync. Every other subscription loses them, so a later refund or expiry webhook of the named one finds no other grantor and takes away Pro that another purchase still grants. When the component does find one, it keeps that purchase's nominal expiry and ignores its grace date. So every refund or expiry webhook makes the backend ask the store again (`reconcileFromStore` in `packages/backend/confect/revenuecat.impl.ts`, scheduled from `packages/backend/convex/http.ts`). Keeping the component's old entitlement ids instead can bring back access the store revoked.
- Until that read lands, the backend can be wrong. If the store does not answer, it stays wrong until the next sync from a device or the web app. A slow read that a second refund overtakes can briefly restore the refunded Pro, the same window `syncFromStore` already has; the second refund's own read settles it.
- When a read finds an entitlement the store no longer lists, `mirrorSubscriber` clears the whole customer, including the component's webhook log that drops duplicate deliveries. A retry of an earlier purchase webhook that lands after a refund is then processed again and grants Pro until the next read. A device sync after a refund always had this; the refund read now opens it at once.
- TRANSFER never triggers a read: RevenueCat's GET would create its source customer again, usually a guest being retired. A guest refunded during its retirement can still be read and recreated upstream.

## When Pro ends

Sync keeps running on Free. Pushes to the personal ledger are refused only when they raise a count past a free cap, so a lapsed ledger over a cap can still edit and delete; shared profiles still need their owner's Pro (`pushFor` in `packages/backend/confect/sync.impl.ts`).
