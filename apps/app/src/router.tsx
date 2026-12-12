import { ConvexQueryClient } from "@convex-dev/react-query";
import { DbClient } from "@tanstack/react-db";
import type { DehydratedDbState } from "@tanstack/react-db";
import { QueryClient } from "@tanstack/react-query";
import { createRouter } from "@tanstack/react-router";
import type { AnyRoute, AnyRouter } from "@tanstack/react-router";
import { setupRouterSsrQueryIntegration } from "@tanstack/react-router-ssr-query";
import { routerWithDbClient } from "@tanstack/react-router-with-db";
import { ConvexHttpClient } from "convex/browser";

import { CrashPage } from "@/components/error-page";
import { guardProfiles } from "@/lib/account-state";
import { guardChunkLoads } from "@/lib/chunk-reload";
import { convexClient, convexConfigured, serverConvexUrl } from "@/lib/convex";
import { ledgerDependencies, serverDependencies, serverSeeds } from "@/lib/db";
import { shieldError } from "@/lib/error-ref";
import { restoreTransactions } from "@/lib/ledger-history";
import { currentProfileId } from "@/lib/profile";
import type { Session } from "@/lib/session";

import { routeTree } from "./routeTree.gen";

const shieldedRoutes = new WeakSet<AnyRoute>();

function shieldRouteErrors<TRouter extends AnyRouter>(router: TRouter) {
    for (const route of Object.values(router.routesById)) {
        if (shieldedRoutes.has(route)) {
            continue;
        }
        shieldedRoutes.add(route);
        const routeOnError = route.options.onError;
        route.options.onError = (cause: unknown) => {
            routeOnError?.(cause);
            throw shieldError(cause);
        };
    }
}

function queryClients() {
    if (!convexConfigured()) {
        return { convexQueryClient: undefined, queryClient: new QueryClient() };
    }
    const convexQueryClient = new ConvexQueryClient(convexClient());
    if (import.meta.env.SSR) {
        convexQueryClient.serverHttpClient = new ConvexHttpClient(serverConvexUrl());
    }
    const queryClient = new QueryClient({
        defaultOptions: {
            queries: { queryFn: convexQueryClient.queryFn(), queryKeyHashFn: convexQueryClient.hashFn() },
        },
    });
    guardProfiles(queryClient);
    convexQueryClient.connect(queryClient);
    return { convexQueryClient, queryClient };
}

export function getRouter() {
    const { convexQueryClient, queryClient } = queryClients();
    const ledger = convexQueryClient
        ? ledgerDependencies(convexQueryClient.convexClient, import.meta.env.SSR ? null : currentProfileId())
        : {};
    const dbClient = new DbClient(import.meta.env.SSR ? serverDependencies() : ledger);
    const session: Session = { token: null };
    const router = createRouter({
        context: { convexQueryClient, dbClient, queryClient, session },
        defaultErrorComponent: CrashPage,
        defaultPreload: "intent",
        routeTree,
        scrollRestoration: true,
        scrollRestorationBehavior: "instant",
        scrollToTopSelectors: ['[data-scroll-restoration-id="dashboard-content"]'],
    });
    if (import.meta.env.SSR) {
        shieldRouteErrors(router);
    } else {
        guardChunkLoads(router);
    }
    setupRouterSsrQueryIntegration({ queryClient, router });
    if (!import.meta.env.SSR) {
        const { hydrate } = router.options;
        router.options.hydrate = async (state) => {
            if (state.dehydratedDbClient) {
                await restoreTransactions(dbClient, state.dehydratedDbClient);
            }
            await hydrate?.(state);
        };
    }
    routerWithDbClient(router, dbClient);
    if (import.meta.env.SSR) {
        const { dehydrate } = router.options;
        router.options.dehydrate = async () => {
            const state = await dehydrate?.();
            const seed = serverSeeds.get(dbClient);
            if (state?.dehydratedDbClient && seed) {
                const ids = new Set(seed.map(({ collectionId }) => collectionId));
                const db: DehydratedDbState = state.dehydratedDbClient;
                const other = db.collections.filter((chunk) => !ids.has(chunk.collectionId));
                db.collections = [...seed, ...other];
            }
            return state;
        };
    }
    return router;
}

declare module "@tanstack/react-router" {
    interface Register {
        router: ReturnType<typeof getRouter>;
    }
}
