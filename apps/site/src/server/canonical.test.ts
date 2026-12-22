import { expect, it } from "vite-plus/test";

import { checkSiteRequest } from "./canonical";

const ask = (path: string, init?: RequestInit) => checkSiteRequest(new Request(`https://tryoutlayr.com${path}`, init));

it.each([
    ["/Pricing/", "/pricing"],
    ["/en/pricing", "/pricing"],
    ["/en", "/"],
    ["/policy", "/privacy"],
    ["/ES/guides/expense-tracker-venezuela/?utm_source=x", "/es/countries/venezuela?utm_source=x"],
    ["//example.com/A", "/example.com/a"],
    ["/en//example.com", "/example.com"],
    ["/app/settings", "https://app.tryoutlayr.com/settings"],
    ["/index.html", "/"],
    ["/index", "/"],
    ["/es/index.html", "/es"],
    ["/es.html", "/es"],
    ["/en/pricing.html", "/pricing"],
])("moves %s to %s in one hop", (from, to) => {
    const response = ask(from);
    expect(response?.status).toBe(301);
    expect(response?.headers.get("location")).toBe(to);
});

it.each([
    "/",
    "/es",
    "/pricing",
    "/es/blog/rss.xml",
    "/de/fragments/light/type",
    "/de/help",
    "/de/get",
    "/_emdash/admin/posts/AbC123/",
])("leaves %s where it is", (path) => {
    expect(ask(path)).toBeNull();
});

it("keeps the method of a moved POST", () => {
    expect(ask("/en/mcp", { method: "POST" })?.status).toBe(308);
});

it("blocks off-site forms before a redirect can forward the body", () => {
    const headers = { "content-type": "Multipart/Form-Data; boundary=abc", origin: "https://other.example" };
    expect(ask("/mcp/", { headers, method: "POST" })?.status).toBe(403);
    expect(ask("/a2a", { headers: { "content-type": "text/plain;charset=utf-8" }, method: "POST" })?.status).toBe(403);
});

it("leaves OAuth forms to EmDash and accepts same-origin site forms and cross-origin JSON", () => {
    const headers = { "content-type": "application/x-www-form-urlencoded", origin: "https://other.example" };
    expect(ask("/_emdash/api/oauth/token", { headers, method: "POST" })).toBeNull();
    expect(ask("/mcp", { headers: { ...headers, origin: "https://tryoutlayr.com" }, method: "POST" })).toBeNull();
    expect(ask("/a2a", { headers: { ...headers, "content-type": "application/json" }, method: "POST" })).toBeNull();
});

it("allows a newly published translation to replace a locale fallback", () => {
    const response = ask("/it/pricing?ref=launch");
    expect(response?.status).toBe(302);
    expect(response?.headers.get("location")).toBe("/pricing?ref=launch");
    expect(response?.headers.get("cache-control")).toBe("private, no-store");
    expect(ask("/it/pricing", { method: "POST" })?.status).toBe(307);
});
