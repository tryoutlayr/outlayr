import type { PolicyNotice } from "@outlayr/backend/confect/legal";
import * as Atom from "effect/reactivity/Atom";
import * as AtomRegistry from "effect/reactivity/AtomRegistry";
import { expect, test, vi } from "vite-plus/test";

import { policyNoticesAtom } from "./policy-notices";

const { watchQuery } = vi.hoisted(() => ({ watchQuery: vi.fn() }));

const seen = (privacy: number) =>
    new Map([
        ["privacyNoticeSeen", privacy],
        ["termsNoticeSeen", 0],
    ]);
const settings = Atom.make(seen(0));

vi.mock("./cloud-runtime", () => ({ cloudRuntime: { convex: { watchQuery } } }));
vi.mock("@/contexts/local-data-context", () => ({
    localDataAtom: Atom.make(null),
    localDataState: () => ({ db: {} }),
}));
vi.mock("@/contexts/display-settings-context", () => ({
    get settingsAtom() {
        return settings;
    },
}));

test("acknowledging one document keeps the list, so the sheet does not close and reopen for the other", () => {
    const effectiveAtMs = Date.UTC(2026, 11, 14);
    const notice: PolicyNotice = {
        changes: { de: [], en: [], es: [], fr: [], pt: [] },
        document: "privacy",
        effectiveAtMs,
        postedAtMs: effectiveAtMs,
    };
    // Only the first subscription has loaded; a replacement would still be waiting on the network.
    watchQuery.mockReturnValue({ localQueryResult: () => undefined, onUpdate: () => () => undefined });
    watchQuery.mockReturnValueOnce({ localQueryResult: () => [notice], onUpdate: () => () => undefined });
    const registry = AtomRegistry.make();
    registry.mount(policyNoticesAtom);
    registry.mount(settings);
    expect(registry.get(policyNoticesAtom)).toStrictEqual([notice]);

    registry.set(settings, seen(effectiveAtMs));

    expect(registry.get(policyNoticesAtom)).toStrictEqual([notice]);
});
