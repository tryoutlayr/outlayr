import { describe, expect, it, vi } from "vite-plus/test";

import { secretPlace } from "./webhook-session";

vi.mock("expo-router", () => ({}));
vi.mock("expo-router/react-navigation", () => ({}));

describe("where a webhook secret is shown", () => {
    it("waits while a screen that did not ask for it is on top", () => {
        expect(secretPlace("sync", "page", "add")).toBe("wait");
        expect(secretPlace("address-b", "page", "address-a")).toBe("wait");
        expect(secretPlace("address", "page")).toBe("wait");
        expect(secretPlace(undefined, "page")).toBe("wait");
    });

    it("takes the place of the sheet that asked, and goes over the page once that sheet has closed", () => {
        expect(secretPlace("add", "page", "add")).toBe("replace");
        expect(secretPlace("page", "page", "add")).toBe("push");
    });
});
