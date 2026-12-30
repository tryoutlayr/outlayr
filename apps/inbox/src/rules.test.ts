import { CODE_HEADER, ruleSubject, sign, SIGNATURE_HEADER } from "@outlayr/backend/confect/lib/bankEmailWire";
import type { RuleAction } from "@outlayr/backend/confect/lib/bankEmailWire";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";

import { manageRule } from "./rules";

const ENV = {
    BANK_EMAIL_SECRET: "s".repeat(40),
    EMAIL_RULES_TOKEN: "token",
    INBOX_DOMAIN: "inbox.example.com",
    WORKER_NAME: "inbox",
    ZONE_ID: "zone",
};
const CODE = "7k2mq4xw9t";

interface Action {
    type: string;
    value: string[];
}

const rule = (value: string, action: Action = { type: "worker", value: ["inbox"] }) => ({
    actions: [action],
    enabled: true,
    id: `id-${value}`,
    matchers: [{ field: "to", type: "literal", value }],
});
type Rule = ReturnType<typeof rule>;

const OURS = rule(`${CODE}@inbox.example.com`);
const SUPPORT = rule("support@example.com", { type: "forward", value: ["someone@example.net"] });
const others = (count: number) => Array.from({ length: count }, (_, index) => rule(`${index}@inbox.example.com`));

/** Cloudflare's rules API over a list in memory, 50 a page. */
function cloudflare(rules: Rule[], refuse: "DELETE" | "POST" | null = null) {
    const changes: string[] = [];
    vi.stubGlobal("fetch", (url: string, init: RequestInit) => {
        const method = init.method ?? "GET";
        const { pathname, searchParams } = new URL(url);
        if (method === refuse) {
            return Promise.resolve(Response.json({ errors: [{ message: "secret" }], success: false }, { status: 500 }));
        }
        if (method === "GET") {
            const from = (Number(searchParams.get("page")) - 1) * 50;
            return Promise.resolve(
                Response.json({
                    result: rules.slice(from, from + 50),
                    result_info: { total_count: rules.length },
                    success: true,
                })
            );
        }
        changes.push(method === "POST" ? `POST ${String(init.body)}` : `DELETE ${pathname.split("/").at(-1)}`);
        return Promise.resolve(Response.json({ success: true }));
    });
    return changes;
}

async function ask(action: RuleAction, code = CODE, signed = ruleSubject(action, code)) {
    const signature = await sign(ENV.BANK_EMAIL_SECRET, signed, new ArrayBuffer(0), Date.now());
    const headers = { [CODE_HEADER]: code, [SIGNATURE_HEADER]: signature };
    return await manageRule(new Request(`https://worker.example.com/${action}`, { headers, method: "POST" }), ENV);
}

afterEach(() => {
    vi.unstubAllGlobals();
});

describe("who may change the rules", () => {
    it.each([
        ["another action", "remove", CODE, ruleSubject("register", CODE)],
        ["another code", "remove", CODE, ruleSubject("remove", "7k2mq4xw9u")],
        ["an email delivery", "remove", CODE, `${CODE}@inbox.example.com`],
    ] as const)("refuses a signature made for %s", async (_, action, code, signed) => {
        const changes = cloudflare([OURS]);
        const response = await ask(action, code, signed);

        expect(response.status).toBe(401);
        expect(changes).toStrictEqual([]);
    });

    it.each(["support", "support@example.com", "7k2mq4xw9t@example.com", ""])(
        "refuses %j, which is not a code, even when signed",
        async (code) => {
            const changes = cloudflare([SUPPORT]);
            const answers = await Promise.all([ask("register", code), ask("remove", code)]);

            expect(answers.map(({ status }) => status)).toStrictEqual([400, 400]);
            expect(changes).toStrictEqual([]);
        }
    );
});

describe("creating a rule", () => {
    it("points the address on our host to this Worker", async () => {
        const changes = cloudflare([SUPPORT]);
        const response = await ask("register");

        await expect(response.json()).resolves.toStrictEqual({ kind: "ready", limit: 200, used: 2 });
        expect(changes).toHaveLength(1);
        expect(changes[0]).toContain(`"value":"${CODE}@inbox.example.com"`);
        expect(changes[0]).toContain('"type":"worker","value":["inbox"]');
    });

    it("creates nothing when an earlier try did, wherever in the list it is", async () => {
        const changes = cloudflare([...others(120), OURS]);
        const response = await ask("register");

        await expect(response.json()).resolves.toStrictEqual({ kind: "ready", limit: 200, used: 121 });
        expect(changes).toStrictEqual([]);
    });

    it("says it is full at the limit", async () => {
        const changes = cloudflare(others(200));
        const response = await ask("register");

        await expect(response.json()).resolves.toMatchObject({ kind: "full" });
        expect(changes).toStrictEqual([]);
    });

    it("passes on a failure without Cloudflare's words", async () => {
        cloudflare([], "POST");
        const response = await ask("register");

        expect(response.status).toBe(502);
        await expect(response.text()).resolves.toBe("rules: Cloudflare answered 500");
    });
});

describe("deleting a rule", () => {
    it("deletes every copy of the address's own rule and no other", async () => {
        const changes = cloudflare([SUPPORT, ...others(60), OURS, { ...OURS, id: "copy" }]);
        const response = await ask("remove");

        await expect(response.json()).resolves.toStrictEqual({ kind: "removed" });
        expect(changes.toSorted()).toStrictEqual(["DELETE copy", `DELETE ${OURS.id}`].toSorted());
    });

    it("is done when there is no such rule", async () => {
        const changes = cloudflare([SUPPORT]);
        const response = await ask("remove");

        await expect(response.json()).resolves.toStrictEqual({ kind: "removed" });
        expect(changes).toStrictEqual([]);
    });

    it.each([
        ["leads to another Worker", rule(`${CODE}@inbox.example.com`, { type: "worker", value: ["other"] })],
        ["forwards to a person", rule(`${CODE}@inbox.example.com`, { type: "forward", value: ["a@example.net"] })],
    ])("refuses a rule that %s", async (_, foreign) => {
        const changes = cloudflare([foreign]);
        const response = await ask("remove");

        expect(response.status).toBe(502);
        expect(changes).toStrictEqual([]);
    });

    it("leaves the same code on another host alone", async () => {
        const changes = cloudflare([rule(`${CODE}@example.com`)]);
        await ask("remove");

        expect(changes).toStrictEqual([]);
    });
});
