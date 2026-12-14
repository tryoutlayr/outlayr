import { createFileRoute } from "@tanstack/react-router";

import { asServed, withoutOneTimeToken } from "@/lib/account";
import { forAuthProxy } from "@/lib/auth-proxy.server";
import { authServer } from "@/lib/auth-server";
import { apiError, asJsonError } from "@/server/api-error";

async function handleAuth({ request }: { request: Request }) {
    const forwarded = await forAuthProxy(await asServed(request), process.env.AUTH_PROXY_SECRET);
    return asJsonError(withoutOneTimeToken(await authServer().handler(forwarded)));
}

export const Route = createFileRoute("/api/auth/$")({
    server: {
        handlers: {
            // Any other method would fall through to the HTML page renderer.
            ANY: () => apiError("method_not_allowed"),
            GET: handleAuth,
            POST: handleAuth,
        },
    },
});
