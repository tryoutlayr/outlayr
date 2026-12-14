// @vitest-environment jsdom
import { ConvexProviderWithAuth, ConvexReactClient, useConvexAuth } from "convex/react";
import { Suspense, act, use } from "react";
import type { ReactNode } from "react";
import { hydrateRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, expect, test, vi } from "vite-plus/test";

import { convexClient } from "./convex";

declare global {
    var IS_REACT_ACT_ENVIRONMENT: boolean;
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const fetchAccessToken = () => Promise.resolve("token");
const signedIn = () => ({ fetchAccessToken, isAuthenticated: true, isLoading: false });

afterEach(() => {
    vi.restoreAllMocks();
    document.body.innerHTML = "";
});

// Stands in for a route chunk that has not arrived yet: the server rendered it, the client is still waiting.
function Ledger({ chunk }: { chunk: Promise<undefined> | null }) {
    const { isAuthenticated } = useConvexAuth();
    if (chunk) {
        use(chunk);
    }
    return <p>{isAuthenticated ? "ledger" : "ledger, signing in"}</p>;
}

// A layer that bails out on the auth change, as route components do, so React walks the change into the boundary.
function Layout({ children }: { children: ReactNode }) {
    return <div>{children}</div>;
}

function Page({ chunk, client }: { chunk: Promise<undefined> | null; client: ConvexReactClient }) {
    return (
        <ConvexProviderWithAuth client={client} useAuth={signedIn}>
            <Layout>
                <Suspense fallback={null}>
                    <Ledger chunk={chunk} />
                </Suspense>
            </Layout>
        </ConvexProviderWithAuth>
    );
}

test("the websocket confirming auth keeps server markup that is still hydrating", async () => {
    let confirm: ((isAuthenticated: boolean) => void) | undefined;
    vi.spyOn(ConvexReactClient.prototype, "setAuth").mockImplementation(
        (...[, onChange]: Parameters<ConvexReactClient["setAuth"]>) => {
            confirm = onChange;
        }
    );
    vi.spyOn(ConvexReactClient.prototype, "clearAuth").mockImplementation(() => undefined);
    vi.stubEnv("VITE_CONVEX_URL", "https://quiet-otter-123.convex.cloud");
    vi.stubEnv("VITE_CONVEX_SITE_URL", "https://quiet-otter-123.convex.site");
    const client = convexClient();
    const container = document.createElement("div");
    container.innerHTML = renderToString(<Page chunk={null} client={client} />);
    document.body.append(container);
    const serverMarkup = container.querySelector("p");

    const chunk = Promise.withResolvers<undefined>();
    const root = await act(async () =>
        hydrateRoot(container, <Page chunk={chunk.promise} client={client} />, { onRecoverableError: () => undefined })
    );
    await act(async () => {
        confirm?.(true);
    });
    expect(container.querySelector("p")).toBe(serverMarkup);

    await act(async () => {
        chunk.resolve(undefined);
        await chunk.promise;
    });
    expect(container.textContent).toBe("ledger");
    act(() => root.unmount());
});
