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

Guest sign-ins allow 10 per caller, then answer 429 "Too many guest sign-ins". Send them through the web app from one network until one is refused, then send one from a second network (a phone hotspot will do):

```sh
curl -s -o /dev/null -w '%{http_code}\n' -X POST https://app.tryoutlayr.com/api/auth/sign-in/anonymous \
  -H 'content-type: application/json' -H 'origin: https://app.tryoutlayr.com' --data '{}'
```

Working, the second network gets 200. Missing or mismatched, it gets 429 too: every web request still lands in the app server's bucket. Each 200 makes a guest account, so keep it to the dozen or so the check needs. Counting limiter keys proves nothing here, since native guests fill the same buckets.

Leave the Better Auth component's `verbose` option off in production. It logs request headers, and its redaction list does not include `x-outlayr-proxy-secret`.

Both hops trust a `cf-connecting-ip` header: Convex for native calls, the app route for web ones. That holds only while the origins take traffic from Cloudflare alone. Production reaches its origin only through the Cloudflare tunnel, with the host's web ports closed ([production-origin.md](./production-origin.md)). A request that reached an origin directly could name any address, so keep it that way.
