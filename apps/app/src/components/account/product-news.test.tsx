// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act } from "react";
import type { ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vite-plus/test";

import { productNewsQuery } from "@/lib/product-news";
import type { ProductNews } from "@/lib/product-news";

import { SignupProductNewsGate } from "./product-news";

const state = vi.hoisted(() => ({ country: "US" as string | null }));
const mutation = vi.hoisted(() => vi.fn((_fn: unknown, _args: unknown) => Promise.resolve(null)));

vi.mock("@/lib/convex", () => ({
    convexClient: () => ({ mutation }),
}));
vi.mock("@tanstack/react-router", () => ({
    useLoaderData: () => ({ country: state.country }),
}));
vi.mock("react-intlayer", () => ({
    useIntlayer: () => ({
        openLedger: "Open my ledger",
        productNewsHint: "Unsubscribe anytime.",
        productNewsLabel: "Email me product news and tips",
        readyTitle: "Your account is ready",
    }),
}));
vi.mock("@/components/ui/switch", () => ({
    Switch: ({
        checked,
        id,
        onCheckedChange,
        ...props
    }: {
        checked: boolean;
        id?: string;
        onCheckedChange?: (checked: boolean) => void;
        "aria-describedby"?: string;
        "aria-labelledby"?: string;
    }) => (
        <button
            aria-checked={checked}
            id={id}
            onClick={() => onCheckedChange?.(!checked)}
            role="switch"
            type="button"
            {...props}
        />
    ),
}));
vi.mock("./auth", () => ({
    AuthHead: ({ body, title }: { body?: ReactNode; title: ReactNode }) => (
        <header>
            <h1>{title}</h1>
            {body}
        </header>
    ),
    AuthSplit: ({ children }: { children: ReactNode }) => <main>{children}</main>,
}));

const news = (overrides: Partial<ProductNews>): ProductNews => ({
    available: true,
    choice: "unanswered",
    email: "new@example.com",
    prompt: "signup",
    ...overrides,
});

afterEach(() => {
    mutation.mockClear();
    state.country = "US";
    document.body.innerHTML = "";
});

async function renderGate(data: ProductNews, country: string | null = "US") {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    state.country = country;
    const client = new QueryClient({
        defaultOptions: { queries: { queryFn: async () => data, retry: false } },
    });
    client.setQueryData(productNewsQuery.queryKey, data);
    const node = document.createElement("div");
    document.body.append(node);
    const root = createRoot(node);
    await import("./product-news-ready");
    await act(async () => {
        root.render(
            <QueryClientProvider client={client}>
                <SignupProductNewsGate checked>
                    <p>dashboard</p>
                </SignupProductNewsGate>
            </QueryClientProvider>
        );
    });
    await act(async () => {
        await new Promise((resolve) => {
            setTimeout(resolve, 0);
        });
    });
    return { node, root };
}

it("saves the shown default with source signup only after Open my ledger is pressed", async () => {
    const { node, root } = await renderGate(news({}));
    try {
        expect(node.querySelector("h1")?.textContent).toBe("Your account is ready");
        expect(node.querySelector("[role=switch]")?.getAttribute("aria-checked")).toBe("true");
        expect(mutation).not.toHaveBeenCalled();
        await act(async () => {
            node.querySelector<HTMLButtonElement>("button[type=submit]")?.click();
            await Promise.resolve();
        });
        expect(mutation).toHaveBeenCalledWith(expect.anything(), {
            choice: "yes",
            countryCode: "US",
            source: "signup",
        });
        expect(node.textContent).toContain("dashboard");
    } finally {
        act(() => root.unmount());
    }
});

it("starts off in opt-in countries and saves an untouched switch as no", async () => {
    const { node, root } = await renderGate(news({}), "DE");
    try {
        expect(node.querySelector("[role=switch]")?.getAttribute("aria-checked")).toBe("false");
        await act(async () => {
            node.querySelector<HTMLButtonElement>("button[type=submit]")?.click();
            await Promise.resolve();
        });
        expect(mutation).toHaveBeenCalledWith(expect.anything(), {
            choice: "no",
            countryCode: "DE",
            source: "signup",
        });
    } finally {
        act(() => root.unmount());
    }
});

it.each([news({ prompt: "ask" }), news({ prompt: null }), news({ available: false })])(
    "never shows the step for returning accounts or unavailable product news",
    async (data) => {
        const { node, root } = await renderGate(data);
        try {
            expect(node.textContent).toBe("dashboard");
        } finally {
            act(() => root.unmount());
        }
    }
);
