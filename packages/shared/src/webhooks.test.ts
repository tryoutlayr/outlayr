import { describe, expect, it } from "vite-plus/test";

import { endpointState } from "./webhooks";

describe("endpoint state", () => {
    it("reads off before a failure, so a turned-off endpoint never looks active", () => {
        expect(endpointState({ disabledAt: 10, failures: 0, lastDelivery: { status: 200 } })).toBe("off");
    });
});
