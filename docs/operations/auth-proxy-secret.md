# Auth proxy secret

The auth limits key on the caller's IP address. Native apps call Convex directly, so Convex reads it from `cf-connecting-ip`. Web sign-in goes through the app server's `/api/auth` route, which calls the Convex site URL itself, so there Convex would see the app server's address for every web user.

With `AUTH_PROXY_SECRET` set on both sides, the app route forwards the visitor's address in `x-outlayr-client-ip` and proves it with `x-outlayr-proxy-secret`. Convex takes that address only when the secret matches; otherwise it reads `cf-connecting-ip` as before. The route drops any `x-outlayr-*` header a client sends.

| Where | Variable | How |
|---|---|---|
| Convex deployment | `AUTH_PROXY_SECRET` | `npx convex env set AUTH_PROXY_SECRET` with the value on stdin |
| App server runtime env (Coolify) | `AUTH_PROXY_SECRET` | Runtime variable, not a build variable and never `VITE_`. A changed value needs a redeploy. |

Both must hold the same value, at least 32 random bytes (`openssl rand -base64 32`). Keep it in 1Password next to the other Outlayr server secrets. Unset or empty on either side, nothing changes: the app forwards the request as before and Convex reads `cf-connecting-ip`. A mismatch fails the same quiet way, so check after setting it.

## Rolling it out

Either side can go first.

1. Generate the value and set it on the Convex deployment. Pipe it, never print it.
2. Set the same value in the app's runtime env and redeploy the app.
3. Deploy the backend if the deployed functions predate this change.

To rotate, set the new value on both sides and redeploy the app. Between the two steps web sign-ins fall back to the shared app server address, so do both together.

## Checking it

The limiter keys are HMACs of the address, so counting them shows nothing personal. From `packages/backend` with the deployment's credentials:

```sh
npx convex data --component rateLimiter rateLimits --format jsonl --limit 1000 \
  | jq -r 'select(.name == "guestSignInPerCaller") | .key' | sort -u | wc -l
```

While the secret is missing or mismatched, web guest sign-ins all land on one key, the app server's. Once it works, the count grows with distinct web visitors.

Both hops trust a `cf-connecting-ip` header: Convex for native calls, the app route for web ones. That holds only while the origins take traffic from Cloudflare alone. A request that reaches an origin directly can name any address, so keep the app and Convex origins closed to everything but Cloudflare.
