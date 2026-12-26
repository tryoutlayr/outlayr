import { ConvexBetterAuthProvider } from "@convex-dev/better-auth/react";
import { useMirror } from "@outlayr/shared/lifecycle";
import { Outlet, createFileRoute, notFound, redirect, rootRouteId } from "@tanstack/react-router";

import { authClient } from "@/lib/auth-client";
import { convexClient } from "@/lib/convex";
import { followSession } from "@/lib/launch-analytics";
import { currentToken, primeSession, signedOut, userOf } from "@/lib/session";

const ACCOUNT_PAGE = /^\/(?:login|connect|i)(?:\/|$)/u;
const INVITE_PAGE = /^\/join(?:\/|$)/u;

export const Route = createFileRoute("/_account")({
    beforeLoad: async ({ context, location, matches }) => {
        const inApp = !ACCOUNT_PAGE.test(location.pathname) && !INVITE_PAGE.test(location.pathname);
        const token = signedOut() ? null : await currentToken(context.session);
        if (!token && matches.at(-1)?.routeId === "/_account/_app/$") {
            throw notFound({ routeId: rootRouteId });
        }
        if (!token && inApp) {
            throw redirect({ search: { redirect: location.href }, to: "/login" });
        }
        if (token) {
            context.convexQueryClient?.serverHttpClient?.setAuth(token);
        }
        return { token };
    },
    component: Account,
    head: () => ({ meta: [{ content: "noindex", name: "robots" }] }),
});

function Account() {
    const { session, token } = Route.useRouteContext();
    useMirror([session, token], () => {
        // Hydration restores the route token without rerunning the app loader that primes the session.
        if (token) {
            primeSession(session, token);
        }
        followSession(token === null ? undefined : userOf(token));
    });
    return (
        <ConvexBetterAuthProvider authClient={authClient} client={convexClient()} initialToken={token}>
            <Outlet />
        </ConvexBetterAuthProvider>
    );
}
