import { DEVICE_ZONE } from "@outlayr/money/zoned-calendar";
import { describe, expect, it } from "vite-plus/test";

import { resolveLedgerZone } from "./ledger-zone";

describe("resolveLedgerZone", () => {
    it("stays on the device until the flag turns on, whatever the ledger names", () => {
        expect(resolveLedgerZone("America/Caracas", "Europe/Madrid", false)).toBe(DEVICE_ZONE);
    });

    it("prefers the home zone, skips a name this runtime can't read, then falls back to the device", () => {
        expect(resolveLedgerZone("America/Caracas", "Europe/Madrid", true).timeZone).toBe("America/Caracas");
        expect(resolveLedgerZone("Mars/Olympus", "Europe/Madrid", true).timeZone).toBe("Europe/Madrid");
        expect(resolveLedgerZone(null, null, true)).toBe(DEVICE_ZONE);
    });
});
