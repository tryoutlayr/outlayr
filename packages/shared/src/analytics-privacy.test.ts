import type { CaptureResult } from "posthog-js";
import { expect, test } from "vite-plus/test";

import { protectEvent, safeUrl, syncRefusals } from "./analytics-privacy";
import { SITE_LOCALES } from "./i18n";

const site = new URL("https://tryoutlayr.com/es/guides/expenses?utm_source=community");
const snapshot: CaptureResult = { event: "$snapshot", properties: { $snapshot_data: ["chunk"] }, uuid: "replay" };

test("blocks queued recording chunks after consent withdrawal or navigation away from a public page", () => {
    expect(protectEvent(snapshot, "site", site, true)).toStrictEqual(snapshot);
    expect(
        protectEvent(snapshot, "site", new URL("/get?utm_source=meta&fbclid=abc", "https://tryoutlayr.com"), true)
    ).toStrictEqual(snapshot);
    expect(protectEvent(snapshot, "site", site, false)).toBeNull();
    expect(protectEvent(snapshot, "app", new URL("https://app.tryoutlayr.com/"), true)).toBeNull();
    for (const path of ["/?checkout=private", "/es/r/private", "/join/code", "/tools/calculator", "/new-page"]) {
        expect(protectEvent(snapshot, "site", new URL(path, site), true)).toBeNull();
    }
});

test("keeps attribution and strips links, titles and account IDs repeated in person updates and metrics", () => {
    const report = "https://tryoutlayr.com/fr/r/secret-report";
    const checkout = "https://app.tryoutlayr.com/pro?checkout=secret-session#secret";
    const event: CaptureResult = {
        $set: { $current_url: checkout, $title: "secret title" },
        $set_once: { $initial_current_url: report, $initial_pathname: "/fr/r/secret-report" },
        event: "purchase_started",
        properties: {
            $referrer: report,
            $session_entry_url: checkout,
            $set: { $pathname: "/accounts/secret-id" },
            $set_once: { $initial_referrer: checkout },
            $web_vitals_LCP_event: {
                attribution: { url: "https://media.example.com/bucket/transaction-photos/secret-id/photo.jpg" },
                navigationURL: checkout,
            },
            $exception_list: [
                {
                    value: "Failed to load https://app.tryoutlayr.com/photos/transaction-photos%2Fsecret-id%2Fphoto.jpg",
                },
                { value: "Failed to load https://logos.tryoutlayr.com/merchants/secret-domain" },
            ],
            utm_source: "community",
        },
        uuid: "event",
    };
    const result = protectEvent(event, "app", new URL(checkout), true);
    expect(result?.properties).toMatchObject({ $referrer: site.origin, utm_source: "community" });
    expect(JSON.stringify(result)).not.toContain("secret");
    expect(safeUrl(checkout)).toBe("https://app.tryoutlayr.com/pro");
});

test("discards errors on sensitive pages, keeping clean stacks on the next SPA route", () => {
    const event: CaptureResult = {
        event: "$exception",
        properties: {
            $exception_list: [{ type: "TypeError", value: "Failed to load https://app.tryoutlayr.com/i/secret-code" }],
        },
        uuid: "error",
    };
    for (const path of [
        "/login",
        "/api/auth/callback",
        "/connect",
        "/pt/plaid/oauth",
        "/es/r/secret",
        "/pro?checkout=secret",
    ]) {
        expect(protectEvent(event, "app", new URL(path, site), true)).toBeNull();
    }
    const result = protectEvent(event, "app", new URL("/accounts", site), true);
    expect(result?.event).toBe("$exception");
    expect(JSON.stringify(result)).not.toContain("secret");
    const delayed = { ...event, properties: { $current_url: "/login?code=secret" } };
    expect(protectEvent(delayed, "app", new URL("/accounts", site), true)).toBeNull();
});

test("hides localized reports and invites in pageviews and URL properties", () => {
    const page = { event: "$pageview", properties: {}, uuid: "page" };
    for (const locale of SITE_LOCALES) {
        for (const path of ["r", "join"]) {
            const url = new URL(`/${locale}/${path}/secret`, site);
            expect(protectEvent(page, "site", url, true)).toBeNull();
            expect(safeUrl(url.href)).not.toContain("secret");
        }
    }
    expect(safeUrl("/ja/pricing")).toBe("/ja/pricing");
});

test("keeps tool outcomes without financial input echoed in agent intent or errors", () => {
    const tool = {
        event: "$mcp_tool_call",
        properties: { $mcp_intent: "secret", $mcp_error_message: "secret", $mcp_is_error: true },
        uuid: "tool",
    };
    expect(protectEvent(tool, "site", site, false)?.properties).toStrictEqual({ $mcp_is_error: true });
    const error = {
        event: "$exception",
        properties: { $exception_source: "mcp.tool_call", $exception_list: [{ value: "secret" }] },
        uuid: "error",
    };
    expect(protectEvent(error, "site", site, false)).toBeNull();
});

test("honors a legacy refusal even when a visitor skips straight to a new project", () => {
    const entries = new Map([["__ph_opt_in_out_us", "0"]]);
    const storage = {
        clear: () => entries.clear(),
        getItem: (key: string) => entries.get(key) ?? null,
        key: (index: number) => [...entries.keys()][index] ?? null,
        get length() {
            return entries.size;
        },
        removeItem: (key: string) => entries.delete(key),
        setItem: (key: string, value: string) => entries.set(key, value),
    };
    const current = "__ph_opt_in_out_eu";
    const prior = "__ph_opt_in_out_us";
    syncRefusals(storage, current);
    expect(entries.get(current)).toBe("0");
    entries.set(prior, "1");
    syncRefusals(storage, current);
    expect(entries.get(current)).toBe("0");
    entries.set(prior, "0");
    syncRefusals(storage, current, true);
    entries.set(current, "1");
    syncRefusals(storage, current);
    expect(entries.get(current)).toBe("1");
    // The old tab granted and then withdrew while the current project was closed.
    entries.set(prior, "1");
    entries.set(prior, "0");
    syncRefusals(storage, current);
    expect(entries.get(current)).toBe("0");
    syncRefusals(storage, current, true);
    entries.set(current, "1");
    entries.set("__ph_opt_in_out_us_out_at", "123456");
    syncRefusals(storage, current);
    expect(entries.get(current)).toBe("0");
});
