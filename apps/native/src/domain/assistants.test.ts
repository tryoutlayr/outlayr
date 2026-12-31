import { describe, expect, it } from "vite-plus/test";

import { assistantById, assistantForClient, connectedApps, connectionAccess, surfaceForClient } from "./assistants";

describe("assistantForClient", () => {
    it("files OpenAI's Codex under Codex, not ChatGPT", () => {
        expect(assistantForClient("OpenAI Codex")?.id).toBe("codex");
        expect(assistantForClient("ChatGPT")?.id).toBe("chatgpt");
    });

    it("files Cursor, now Grok Build, under Grok", () => {
        expect(assistantForClient("Cursor")?.id).toBe("grok");
    });

    it("matches whole words only", () => {
        expect(assistantForClient("MaxAI")).toBeNull();
        expect(assistantForClient("Claude Code (outlayr)")?.id).toBe("claude");
    });

    it("knows no assistant for an unknown or missing name", () => {
        expect(assistantForClient("Zapier")).toBeNull();
        expect(assistantForClient(undefined)).toBeNull();
    });
});

describe("connectedApps", () => {
    it("merges one assistant's connections and lists the latest used first", () => {
        const apps = connectedApps([
            { createdAt: 1, id: "a", lastUsedAt: 10, name: "Claude", scopes: [] },
            { createdAt: 2, id: "b", name: "Zapier", scopes: [] },
            { createdAt: 3, id: "c", lastUsedAt: 50, name: "Claude Code (outlayr)", scopes: [] },
        ]);
        expect(apps.map((app) => [app.label, app.connections.length, app.lastAt])).toStrictEqual([
            ["Claude", 2, 50],
            ["Zapier", 1, 2],
        ]);
    });

    it("never files a personal API key under an assistant, whatever its name", () => {
        const [app] = connectedApps([{ createdAt: 1, id: "a", kind: "apiKey", name: "Claude backup", scopes: [] }]);
        expect(app?.assistant).toBeNull();
        expect(app?.label).toBe("Claude backup");
    });

    it("keeps a row per app under Others", () => {
        const apps = connectedApps([
            { createdAt: 1, id: "a", name: "Visual Studio Code", scopes: [] },
            { createdAt: 2, id: "b", name: "Some MCP app", scopes: [] },
        ]);
        expect(apps.map((app) => app.label)).toStrictEqual(["Some MCP app", "Visual Studio Code"]);
    });
});

describe("connectionAccess", () => {
    it("claims only what the user approved, across an assistant's connections", () => {
        expect(
            connectionAccess([
                { createdAt: 1, id: "a", scopes: ["ledger:read"] },
                { createdAt: 2, id: "b", scopes: ["ledger:read", "ledger:write"] },
            ])
        ).toStrictEqual({ edits: false, logs: true, manages: false, reads: true, readsGoals: false });
    });
});

describe("surfaceForClient", () => {
    it("tells an assistant's apps apart by the name each one registers", () => {
        const claude = assistantById("claude");
        const grok = assistantById("grok");
        if (claude === undefined || grok === undefined) {
            throw new Error("missing assistant");
        }
        expect(surfaceForClient(claude, "claude-code")?.label).toBe("Claude Code");
        expect(surfaceForClient(claude, "Claude")?.label).toBe("Claude");
        expect(surfaceForClient(grok, "Grok Build CLI")?.label).toBe("Grok Build CLI");
    });
});
