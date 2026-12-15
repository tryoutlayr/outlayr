import { describe, expect, it } from "vite-plus/test";

import { travelZone } from "./travel-zone";

const winter = Date.UTC(2026, 0, 15);
const summer = Date.UTC(2026, 6, 15);

describe("travelZone", () => {
    it("suggests a switch only while daylight saving puts New York ahead of Lima", () => {
        expect(travelZone("America/Lima", "America/New_York", winter)).toBeNull();
        expect(travelZone("America/Lima", "America/New_York", summer)).toBe("America/New_York");
    });

    it("ignores different names for the same current offset", () => {
        expect(travelZone("Europe/Lisbon", "Europe/London", winter)).toBeNull();
    });

    it.each([null, "Mars/Olympus"])("skips an unknown home or device zone (%s)", (unknown) => {
        expect(travelZone(unknown, "Europe/Madrid", winter)).toBeNull();
        expect(travelZone("Europe/Madrid", unknown, winter)).toBeNull();
    });
});
