import { describe, expect, it, vi } from "vite-plus/test";

import { secretPlace } from "./webhook-session";

vi.mock("expo-router", () => ({}));
vi.mock("expo-router/react-navigation", () => ({}));

const PAGE = { key: "page", name: "settings/integrations/webhooks/index" };
const ADD = { key: "add", name: "settings/integrations/webhooks/add" };
const SYNC = { key: "sync", name: "settings/sync" };
const OTHER_PAGE = { key: "other", name: "settings/integrations/webhooks/index" };

const place = (...routes: { key: string; name: string }[]) =>
    secretPlace({ index: routes.length - 1, routes }, PAGE.key);

describe("where a webhook secret is shown", () => {
    it("never lands on a screen that did not ask for it", () => {
        expect(place(PAGE, SYNC)).toBe("wait");
        expect(place(PAGE, ADD, SYNC)).toBe("wait");
        expect(place(PAGE, OTHER_PAGE)).toBe("wait");
        expect(place(PAGE, OTHER_PAGE, ADD)).toBe("wait");
    });

    it("takes the place of the page's own sheet, and goes over the page once that sheet has closed", () => {
        expect(place(PAGE, ADD)).toBe("replace");
        expect(place(PAGE)).toBe("push");
    });
});
