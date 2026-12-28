import {
    addressFor,
    CODE_HEADER,
    isCode,
    RULE_PATHS,
    ruleSubject,
    SIGNATURE_HEADER,
    verify,
} from "@outlayr/backend/confect/lib/bankEmailWire";
import type { RuleAction, RuleAnswer } from "@outlayr/backend/confect/lib/bankEmailWire";

import type { InboxEnv } from "./receive";

// Cloudflare's limit for the zone, which support@ and the other people's addresses share.
const MAX_RULES = 200;
const PAGE_SIZE = 50;
const API_TIMEOUT_MS = 10_000;

interface Rule {
    actions?: readonly { type?: string; value?: readonly string[] }[];
    enabled?: boolean;
    id?: string;
    matchers?: readonly { field?: string; type?: string; value?: string }[];
}

interface ApiAnswer<Result> {
    result?: Result;
    result_info?: { total_count?: number };
    success?: boolean;
}

type RulesEnv = Pick<InboxEnv, "BANK_EMAIL_SECRET" | "EMAIL_RULES_TOKEN" | "INBOX_DOMAIN" | "WORKER_NAME" | "ZONE_ID">;

// Marks the errors written here, the only ones passed on. Any other could carry words that name an address.
const REASON = "rules: ";

const unavailable = (reason: string) => new Error(`${REASON}${reason}`);

async function callApi<Result>(env: RulesEnv, path: string, init: RequestInit = {}) {
    const response = await fetch(
        `https://api.cloudflare.com/client/v4/zones/${env.ZONE_ID}/email/routing/rules${path}`,
        {
            ...init,
            headers: { authorization: `Bearer ${env.EMAIL_RULES_TOKEN}`, "content-type": "application/json" },
            signal: AbortSignal.timeout(API_TIMEOUT_MS),
        }
    );
    if (init.method === "DELETE" && response.status === 404) {
        return { success: true };
    }
    const answer = response.ok ? await response.json<ApiAnswer<Result>>() : undefined;
    if (answer?.success !== true) {
        throw unavailable(`Cloudflare answered ${response.status}`);
    }
    return answer;
}

async function listRules(env: RulesEnv) {
    const page = async (number: number) => {
        const { result, result_info: info } = await callApi<Rule[]>(env, `?per_page=${PAGE_SIZE}&page=${number}`);
        if (!Array.isArray(result) || info?.total_count === undefined) {
            throw unavailable("Cloudflare sent no list");
        }
        return { rules: result, total: info.total_count };
    };
    const first = await page(1);
    const rest = await Promise.all(
        Array.from({ length: Math.ceil(first.total / PAGE_SIZE) - 1 }, (_, index) => page(index + 2))
    );
    const rules = [first, ...rest].flatMap((part) => part.rules);
    // A rule that came or went between two pages shifts the next one, which could hide the rule we look for.
    if (rest.some(({ total }) => total !== first.total) || rules.length < first.total) {
        throw unavailable("The rules changed while reading them");
    }
    return rules;
}

const matches = ({ matchers = [] }: Rule, address: string) =>
    matchers.some(({ value }) => value?.toLowerCase() === address);

/** The rule of exactly this address, leading to this Worker and nowhere else. No other rule may be deleted. */
const isOurs = ({ actions = [], matchers = [] }: Rule, address: string, workerName: string) =>
    matchers.length === 1 &&
    matchers[0]?.type === "literal" &&
    matchers[0].field === "to" &&
    matchers[0].value?.toLowerCase() === address &&
    actions.length === 1 &&
    actions[0]?.type === "worker" &&
    actions[0].value?.length === 1 &&
    actions[0].value[0] === workerName;

async function register(env: RulesEnv, address: string): Promise<RuleAnswer> {
    const rules = await listRules(env);
    const existing = rules.filter((rule) => matches(rule, address));
    // An earlier try may have created it and lost the answer.
    if (existing.some((rule) => rule.enabled === true && isOurs(rule, address, env.WORKER_NAME))) {
        return { kind: "ready", limit: MAX_RULES, used: rules.length };
    }
    if (existing.length > 0) {
        throw unavailable("Another rule holds this address");
    }
    if (rules.length >= MAX_RULES) {
        return { kind: "full", limit: MAX_RULES, used: rules.length };
    }
    await callApi(env, "", {
        body: JSON.stringify({
            actions: [{ type: "worker", value: [env.WORKER_NAME] }],
            enabled: true,
            matchers: [{ field: "to", type: "literal", value: address }],
            name: "Outlayr bank email",
        }),
        method: "POST",
    });
    return { kind: "ready", limit: MAX_RULES, used: rules.length + 1 };
}

async function remove(env: RulesEnv, address: string): Promise<RuleAnswer> {
    const rules = await listRules(env);
    const existing = rules.filter((rule) => matches(rule, address));
    if (!existing.every((rule) => rule.id !== undefined && isOurs(rule, address, env.WORKER_NAME))) {
        throw unavailable("Another rule holds this address");
    }
    // More than one when a create was repeated before the first showed up in the list.
    await Promise.all(existing.map(({ id }) => callApi(env, `/${id}`, { method: "DELETE" })));
    return { kind: "removed" };
}

const ACTIONS: Record<RuleAction, typeof register> = { register, remove };

/** The backend asks for one code, never an address: the host is always ours. */
export async function manageRule(request: Request, env: RulesEnv) {
    const { pathname } = new URL(request.url);
    const action = (["register", "remove"] as const).find((name) => RULE_PATHS[name] === pathname);
    if (action === undefined || request.method !== "POST") {
        return new Response("not_found", { status: 404 });
    }
    const code = request.headers.get(CODE_HEADER) ?? "";
    const signature = request.headers.get(SIGNATURE_HEADER) ?? "";
    const signed = { body: new ArrayBuffer(0), signature, subject: ruleSubject(action, code) };
    if (!(await verify(env.BANK_EMAIL_SECRET, signed, Date.now()))) {
        return new Response("unauthorized", { status: 401 });
    }
    if (!isCode(code) || env.INBOX_DOMAIN === "" || env.ZONE_ID === "") {
        return new Response("refused", { status: 400 });
    }
    try {
        return Response.json(await ACTIONS[action](env, addressFor(code, env.INBOX_DOMAIN)));
    } catch (error) {
        // This Worker keeps no logs, so the backend is told why.
        return new Response(
            error instanceof Error && error.message.startsWith(REASON) ? error.message : "unavailable",
            { status: 502 }
        );
    }
}
