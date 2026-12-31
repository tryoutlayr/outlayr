# Mercado Pago link

Mercado Pago is its own feature, not a bank in the picker. It files through a `bankAccounts` row with provider `mercadopago` so it gets the bank filer's dedupe, categories and rates, and `isBankRow` keeps that row out of every bank screen, pull and sweep. It needs Pro, not the `banking` entitlement.

## The token can move money

Mercado Pago grants payments read and write even though only read is asked for. The client in `packages/banking` therefore exports named requests and no general call, its errors carry no cause (an HTTP or schema error quotes the URL or the payment), and tokens are only stored sealed.

Disconnecting deletes our copy of the access. We do not call a revoke endpoint, so the authorization stays listed in the person's Mercado Pago account until they remove it or it expires.

## The callback links nothing

`/mercadopago/callback` is public, and whoever opens a sign-in link may not be who started it. Otherwise an attacker could send their own link to someone and receive that person's movements. The callback only passes the code to a fixed address for the platform that started the sign-in, and `finishLink` refuses unless the session belongs to the person who did.

## Direction comes from the search

On a payment someone made, `payer.id` is usually not their id. The search that listed it (`payer.id=` or `collector.id=`) is the only thing that says whether money left or arrived. Balance top-ups come back from both, so they are skipped.

## Refresh tokens work once

A pair is saved before its access token is used, and the lease on the bank row allows one refresher. If the answer to a refresh is lost on the way, the old token may already be spent, and the next refresh ends in `reconnect`. Refreshing starts a month before expiry, so that is rare.

## The walk goes by date, not by offset

Payments are read by last update, oldest first, and the cursor is a date. A payment that changes mid-walk moves to the end, which would shift later offsets and skip its neighbor.

## Matching an entry that is already there

The filer matches a payment to an entry logged by a phone, by hand or from a bank email. A bank row knows its ledger account, which rules out most coincidences. This one has none, so an equal amount also needs the same merchant or the same day. A stretch with too many rows to read, like a shop's sales, is filed without looking for a match.

It never matches one that another linked bank filed, because a ledger row belongs to one bank record. Somebody whose card is linked through a bank and also used in Mercado Pago gets both.
