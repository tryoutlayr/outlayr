import type { AssistantMarkId } from "@/components/assistant-marks";
import type { TranslationKey } from "@/i18n/catalog";

export const MCP_SERVER_URL = "https://edge.tryoutlayr.com/mcp";

/** `chat` opens the assistant's own settings; `cli` hands the user a setup prompt and a command to paste. */
export type AssistantSurface =
    | {
          readonly kind: "chat";
          readonly label: string;
          /** The name it had when older connections were made. */
          readonly formerly?: string;
          readonly openUrl?: string;
          readonly steps: readonly AssistantStep[];
      }
    | {
          readonly kind: "cli";
          readonly label: string;
          readonly formerly?: undefined;
          /** Translated label, for a surface that isn't a product name. */
          readonly labelKey?: TranslationKey;
          readonly command?: string;
          /** What to do once the agent has the server, usually how to sign in. */
          readonly signIn: TranslationKey;
      };

export interface AssistantStep {
    readonly text: TranslationKey;
    /** The step shows the server URL with a copy action. */
    readonly url?: true;
}

export interface Assistant {
    readonly id: AssistantId;
    readonly mark: AssistantMarkId | null;
    readonly name: string;
    /** Translated name, for a row that isn't a product name. */
    readonly nameKey?: TranslationKey;
    /** Lowercase words of the client name an app registers when it signs in. */
    readonly matches: readonly string[];
    readonly surfaces: readonly AssistantSurface[];
}

/** Every app the list does not know, and the few it does that are no assistant's own. */
export const OTHER_ASSISTANTS = "others";
/** The label of the setup steps that suit any app. */
export const ANY_APP = "Other";

const SIGN_IN: AssistantStep = { text: "settings.assistants.step.signIn" };

const ASSISTANT_LIST = [
    {
        id: "claude",
        mark: "claude",
        matches: ["claude"],
        name: "Claude",
        surfaces: [
            {
                kind: "chat",
                label: "Claude",
                openUrl: "https://claude.ai/settings/connectors",
                steps: [
                    { text: "settings.assistants.claude.connectors" },
                    { text: "settings.assistants.step.nameAndPaste", url: true },
                    SIGN_IN,
                ],
            },
            {
                command: `claude mcp add --transport http outlayr ${MCP_SERVER_URL}`,
                kind: "cli",
                label: "Claude Code",
                signIn: "settings.assistants.claudeCode.signIn",
            },
        ],
    },
    {
        id: "chatgpt",
        mark: "chatgpt",
        matches: ["chatgpt", "openai"],
        name: "ChatGPT",
        surfaces: [
            {
                kind: "chat",
                label: "ChatGPT",
                openUrl: "https://chatgpt.com/plugins",
                steps: [
                    { text: "settings.assistants.chatgpt.connectors" },
                    { text: "settings.assistants.step.nameAndPaste", url: true },
                    SIGN_IN,
                ],
            },
        ],
    },
    {
        id: "gemini",
        mark: "gemini",
        matches: ["gemini"],
        name: "Gemini",
        surfaces: [
            {
                command: `gemini mcp add --transport http outlayr ${MCP_SERVER_URL}`,
                kind: "cli",
                label: "Gemini CLI",
                signIn: "settings.assistants.gemini.signIn",
            },
        ],
    },
    {
        id: "grok",
        mark: "grok",
        // Grok Build was Cursor, and an app keeps the client name it registered with.
        matches: ["grok", "cursor"],
        name: "Grok",
        surfaces: [
            {
                kind: "chat",
                label: "Grok",
                openUrl: "https://grok.com",
                steps: [
                    { text: "settings.assistants.grok.connectors" },
                    { text: "settings.assistants.step.nameAndPaste", url: true },
                    SIGN_IN,
                ],
            },
            {
                formerly: "Cursor",
                kind: "chat",
                label: "Grok Build",
                steps: [
                    { text: "settings.assistants.grokBuild.settings" },
                    { text: "settings.assistants.step.nameAndPaste", url: true },
                    SIGN_IN,
                ],
            },
            {
                command: `grok mcp add --transport http outlayr ${MCP_SERVER_URL}`,
                kind: "cli",
                label: "Grok Build CLI",
                signIn: "settings.assistants.grokCli.signIn",
            },
        ],
    },
    {
        id: "codex",
        mark: "codex",
        matches: ["codex"],
        name: "Codex",
        surfaces: [
            {
                command: `codex mcp add outlayr --url ${MCP_SERVER_URL}`,
                kind: "cli",
                label: "Codex",
                signIn: "settings.assistants.codex.signIn",
            },
        ],
    },
    {
        id: OTHER_ASSISTANTS,
        mark: "vscode",
        matches: ["visual studio code", "vscode", "vs code"],
        name: "Others",
        nameKey: "settings.hub.others",
        surfaces: [
            {
                kind: "chat",
                label: "VS Code",
                steps: [
                    { text: "settings.assistants.vscode.palette" },
                    { text: "settings.assistants.vscode.http", url: true },
                    SIGN_IN,
                ],
            },
            {
                kind: "cli",
                label: ANY_APP,
                labelKey: "settings.assistants.other.label",
                signIn: "settings.assistants.other.signIn",
            },
        ],
    },
] as const satisfies readonly (Omit<Assistant, "id"> & { id: string })[];

export type AssistantId = (typeof ASSISTANT_LIST)[number]["id"];

export const ASSISTANTS: readonly Assistant[] = ASSISTANT_LIST;

export function assistantById(id: string): Assistant | undefined {
    return ASSISTANTS.find((assistant) => assistant.id === id);
}

// Codex comes before ChatGPT: "OpenAI Codex" would otherwise match ChatGPT's "openai".
const MATCH_ORDER: readonly AssistantId[] = ["codex", "claude", "chatgpt", "gemini", "grok", "others"];

/** The assistant an MCP client name belongs to, or null for an app this list doesn't know. */
export function assistantForClient(clientName: string | undefined): Assistant | null {
    const name = clientName?.toLowerCase() ?? "";
    if (name === "") {
        return null;
    }
    for (const id of MATCH_ORDER) {
        const assistant = assistantById(id);
        if (assistant?.matches.some((words) => new RegExp(`\\b${words}\\b`, "u").test(name))) {
            return assistant;
        }
    }
    return null;
}

export interface McpConnection {
    readonly createdAt: number;
    readonly id: string;
    /** A personal API key is named by its owner, so its name says nothing about the app using it. */
    readonly kind?: "apiKey" | "oauth";
    readonly lastUsedAt?: number;
    readonly name?: string;
    /** What the user approved when they connected it. */
    readonly scopes: readonly string[];
}

/** What an assistant can do through at least one of its connections. */
export interface ConnectionAccess {
    readonly changesBudgets: boolean;
    readonly changesCategories: boolean;
    readonly changesGoals: boolean;
    readonly edits: boolean;
    /** Repeating entries, installments and existing transfers, which it has to find first. */
    readonly editsWhatItReads: boolean;
    readonly logs: boolean;
    readonly reads: boolean;
    readonly readsGoals: boolean;
}

const READ = "ledger:read";
const READ_GOALS = "ledger:goals:read";
const LOG = "ledger:write";
const EDIT = "ledger:edit";
const MANAGE = "ledger:manage";

/** The scopes each tool asks for are in the backend's `confect/mcp.ts`. One connection must hold all of them. */
export function connectionAccess(connections: readonly McpConnection[]): ConnectionAccess {
    const can = (...needed: readonly string[]) =>
        connections.some(({ scopes }) => needed.every((scope) => scopes.includes(scope)));
    return {
        changesBudgets: can(MANAGE, READ),
        changesCategories: can(MANAGE),
        changesGoals: can(MANAGE, READ, READ_GOALS),
        edits: can(EDIT),
        editsWhatItReads: can(EDIT, READ),
        logs: can(LOG),
        reads: can(READ),
        readsGoals: can(READ_GOALS),
    };
}

/** Which of an assistant's apps a client name is. A name that says only the assistant is its first one. */
export function surfaceForClient(assistant: Assistant, clientName: string | undefined): AssistantSurface | undefined {
    const name = clientName?.toLowerCase().replaceAll("-", " ") ?? "";
    // The longest label wins: "Claude Code" also contains "Claude".
    const [named] = assistant.surfaces
        .filter(({ formerly, label }) => [label, formerly].some((words) => words && name.includes(words.toLowerCase())))
        .sort((a, b) => b.label.length - a.label.length);
    return named ?? assistant.surfaces[0];
}

export interface ConnectedApp {
    /** Null for a client name the list doesn't know; the row then shows that name. */
    readonly assistant: Assistant | null;
    readonly connections: readonly McpConnection[];
    readonly key: string;
    readonly label: string;
    /** The latest use across its connections, falling back to when the newest was made. */
    readonly lastAt: number;
    /** Undefined until one of its connections has been used. */
    readonly lastUsedAt: number | undefined;
}

/** Groups connections by assistant, most recently used first. Unknown clients keep a row per name. */
export function connectedApps(connections: readonly McpConnection[]): readonly ConnectedApp[] {
    const groups = new Map<
        string,
        { assistant: Assistant | null; connections: McpConnection[]; key: string; label: string }
    >();
    for (const connection of connections) {
        const assistant = connection.kind === "apiKey" ? null : assistantForClient(connection.name);
        // "Others" covers many apps, so each keeps its own name and row.
        const named = assistant !== null && assistant.id !== OTHER_ASSISTANTS;
        const label = named ? assistant.name : (connection.name?.trim() ?? "");
        const key = named ? `assistant:${assistant.id}` : `client:${label.toLowerCase()}`;
        const group = groups.get(key) ?? { assistant, connections: [], key, label };
        group.connections.push(connection);
        groups.set(key, group);
    }
    return [...groups.values()]
        .map((group) => {
            const used = group.connections.flatMap((connection) =>
                connection.lastUsedAt === undefined ? [] : [connection.lastUsedAt]
            );
            return {
                ...group,
                lastAt: Math.max(
                    ...group.connections.map((connection) => connection.lastUsedAt ?? connection.createdAt)
                ),
                lastUsedAt: used.length === 0 ? undefined : Math.max(...used),
            };
        })
        .sort((a, b) => b.lastAt - a.lastAt);
}
