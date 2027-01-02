import { useState } from "react";

import { connectedApps } from "@/domain/assistants";
import type { ConnectedApp, McpConnection } from "@/domain/assistants";
import type { McpConnectionsResult, RevokeMcpConnection } from "@/hooks/use-mcp-connections";
import { useTimers } from "@/lib/lifecycle";

const DAY = 86_400_000;
const NOW = Date.now();
const EVERYTHING = ["ledger:read", "ledger:goals:read", "ledger:write", "ledger:edit", "ledger:manage"];

const CONNECTIONS = {
    chatgpt: [{ createdAt: NOW - 3 * DAY, id: "chatgpt", lastUsedAt: NOW - DAY, name: "ChatGPT", scopes: EVERYTHING }],
    claude: [{ createdAt: NOW - 3 * DAY, id: "claude", lastUsedAt: NOW, name: "Claude", scopes: EVERYTHING }],
    none: [],
    readonly: [{ createdAt: NOW - DAY, id: "codex", name: "Codex", scopes: ["ledger:read"] }],
    twins: [
        { createdAt: NOW - 9 * DAY, id: "client", kind: "oauth", name: "VS Code", scopes: EVERYTHING },
        { createdAt: NOW - DAY, id: "key", kind: "apiKey", name: "VS Code", scopes: ["ledger:manage"] },
    ],
    two: [
        { createdAt: NOW - 9 * DAY, id: "claude", lastUsedAt: NOW, name: "Claude", scopes: EVERYTHING },
        {
            createdAt: NOW - 9 * DAY,
            id: "claude-code",
            lastUsedAt: NOW - 6 * DAY,
            name: "Claude Code (outlayr)",
            scopes: EVERYTHING,
        },
    ],
    unknown: [
        {
            createdAt: NOW - DAY,
            id: "windsurf",
            lastUsedAt: NOW,
            name: "Windsurf",
            scopes: ["ledger:read", "ledger:write"],
        },
    ],
} as const satisfies Record<string, readonly McpConnection[]>;

function isShow(show: string | undefined): show is keyof typeof CONNECTIONS {
    return show !== undefined && Object.hasOwn(CONNECTIONS, show);
}

export interface AssistantFixture {
    first: ConnectedApp | undefined;
    result: McpConnectionsResult;
    revoke: RevokeMcpConnection;
}

/** `?show=<none|claude|chatgpt|two|twins|readonly|unknown|error|loading>&fail=1`: disconnecting is slow, or fails. */
export function useAssistantFixture({ fail, show }: { fail?: string; show?: string }): AssistantFixture {
    const start: readonly McpConnection[] = isShow(show) ? CONNECTIONS[show] : [];
    const [connections, setConnections] = useState(start);
    const timers = useTimers();
    const revoke: RevokeMcpConnection = async (id) => {
        await new Promise((resolve) => {
            timers.after(1000, () => resolve(undefined));
        });
        if (fail !== undefined) {
            throw new Error("fixture");
        }
        setConnections((current) => current.filter((connection) => connection.id !== id));
    };
    const [first] = connectedApps(start);
    if (show === "error" || show === "loading") {
        return { first, result: { kind: show }, revoke };
    }
    return { first, result: { apps: connectedApps(connections), kind: "ready" }, revoke };
}
