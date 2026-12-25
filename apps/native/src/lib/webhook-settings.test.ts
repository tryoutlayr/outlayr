import { INBOUND_TOKEN_PREFIX, SIGNING_SECRET_PREFIX } from "@outlayr/shared/webhooks";
import { describe, expect, it } from "vite-plus/test";

import { mintWebhookSecret } from "./webhook-settings";

const SECRET_FORMAT = /^[A-Za-z0-9_-]{32,128}$/;
const BYTES = new Uint8Array(32).fill(251);

describe("webhook secrets", () => {
    it("mints a token the backend accepts, with no padding or plus signs", () => {
        const token = mintWebhookSecret(INBOUND_TOKEN_PREFIX, BYTES);
        expect(token.startsWith(INBOUND_TOKEN_PREFIX)).toBe(true);
        expect(token.slice(INBOUND_TOKEN_PREFIX.length)).not.toMatch(/[=+/]/);
        expect(token).toMatch(SECRET_FORMAT);
        expect(mintWebhookSecret(SIGNING_SECRET_PREFIX, BYTES)).toMatch(SECRET_FORMAT);
    });
});
