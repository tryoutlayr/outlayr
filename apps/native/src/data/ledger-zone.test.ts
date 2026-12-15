import { DEVICE_ZONE } from "@outlayr/money/zoned-calendar";
import { describe, expect, it } from "vite-plus/test";

import { resolveLedgerZone } from "./ledger-zone";

describe("resolveLedgerZone", () => {
    it("falls back to the device if disabled, whatever the ledger names", () => {
        expect(resolveLedgerZone("America/Caracas", "Europe/Madrid", false)).toBe(DEVICE_ZONE);
    });

    it("prefers the home zone, skips a name this runtime can't read, then falls back to the device", () => {
        expect(resolveLedgerZone("America/Caracas", "Europe/Madrid").timeZone).toBe("America/Caracas");
        expect(resolveLedgerZone("Mars/Olympus", "Europe/Madrid").timeZone).toBe("Europe/Madrid");
        expect(resolveLedgerZone(null, null)).toBe(DEVICE_ZONE);
    });
});
