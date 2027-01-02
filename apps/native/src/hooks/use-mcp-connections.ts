import { api } from "@outlayr/backend/convex/_generated/api";
import { useMutation, useQueries } from "convex/react";

import { connectedApps } from "@/domain/assistants";
import type { ConnectedApp, McpConnection } from "@/domain/assistants";
import { cloudRuntime } from "@/lib/cloud-runtime";
import { useCloudAccount } from "@/lib/convex";

const CONNECTIONS_REQUEST = { connections: { args: {}, query: api.mcp.listConnections } };
const NO_REQUEST = {};

export type McpConnectionsResult =
    | { kind: "error" }
    | { kind: "loading" }
    | { kind: "ready"; apps: readonly ConnectedApp[] };

const NO_CONNECTIONS: McpConnectionsResult = { kind: "ready", apps: [] };

function useConvexConnections(): McpConnectionsResult {
    // Like the bank overview: only a token Convex accepted opens the subscription, and signed out has none.
    const signedIn = useCloudAccount();
    const result: readonly McpConnection[] | Error | undefined = useQueries(
        signedIn ? CONNECTIONS_REQUEST : NO_REQUEST
    ).connections;
    if (!signedIn) {
        return NO_CONNECTIONS;
    }
    if (result instanceof Error) {
        return { kind: "error" };
    }
    if (result === undefined) {
        return { kind: "loading" };
    }
    return { kind: "ready", apps: connectedApps(result) };
}

// Builds without a cloud runtime mount no Convex provider, and useQueries throws without one even when empty.
export const useMcpConnections = cloudRuntime === null ? () => NO_CONNECTIONS : useConvexConnections;

export type RevokeMcpConnection = (id: string) => Promise<void>;

function useConvexRevoke(): RevokeMcpConnection {
    const revoke = useMutation(api.mcp.revokeConnection);
    return async (id) => {
        await revoke({ id });
    };
}

const revokeNothing: RevokeMcpConnection = () => Promise.resolve();

export const useRevokeMcpConnection = cloudRuntime === null ? () => revokeNothing : useConvexRevoke;
