import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as AtomRegistry from "effect/reactivity/AtomRegistry";
import { beforeEach, describe, expect, it, vi } from "vite-plus/test";

const waitForProductNewsAfterSignIn = vi.hoisted(() => vi.fn());

vi.mock("@/lib/product-news", () => ({ waitForProductNewsAfterSignIn }));
vi.mock("@/lib/provider-revocation", () => ({ persistProviderBinding: vi.fn(() => Effect.void) }));
vi.mock("@/lib/usage-events", () => ({ trackUsage: vi.fn() }));

import { appRuntime } from "@/lib/runtime";

import { signInEmailCommand, signUpEmailCommand, verifyEmailCommand } from "./auth-flow-commands";

const input = { email: "alex@example.com", fetchOptions: { headers: {} } };

async function run<W, A, E>(
    command: { run: (registry: AtomRegistry.AtomRegistry, input: W) => Promise<AsyncResult.AsyncResult<A, E>> },
    value: W
) {
    const registry = AtomRegistry.make({ initialValues: [[appRuntime.layer, Layer.empty]] });
    try {
        return await command.run(registry, value);
    } finally {
        registry.dispose();
    }
}

beforeEach(() => {
    waitForProductNewsAfterSignIn.mockReset();
    waitForProductNewsAfterSignIn.mockReturnValue(Effect.void);
});

describe("email product news check", () => {
    it("does not check product news while an account is still unverified", async () => {
        const client = {
            emailOtp: {
                verifyEmail: vi.fn(async () => ({ data: { user: { email: input.email, id: "user-1" } }, error: null })),
            },
            signIn: {
                email: vi.fn(async () => ({
                    data: null,
                    error: { code: "EMAIL_NOT_VERIFIED", message: "Verify your email" },
                })),
            },
            signUp: {
                email: vi.fn(async () => ({ data: { user: { email: input.email, id: "user-1" } }, error: null })),
            },
        };

        const created = await run(signUpEmailCommand, { ...input, client: client as never, password: "password-1" });
        expect(AsyncResult.isSuccess(created)).toBe(true);
        expect(waitForProductNewsAfterSignIn).not.toHaveBeenCalled();

        const unverified = await run(signInEmailCommand, { ...input, client: client as never, password: "password-1" });
        expect(AsyncResult.isSuccess(unverified) && unverified.value).toBe("verify");
        expect(waitForProductNewsAfterSignIn).not.toHaveBeenCalled();

        const verified = await run(verifyEmailCommand, { ...input, client: client as never, otp: "000000" });
        expect(AsyncResult.isSuccess(verified) && verified.value).toBe("user-1");
        expect(waitForProductNewsAfterSignIn).toHaveBeenCalledWith("user-1");
    });
});
