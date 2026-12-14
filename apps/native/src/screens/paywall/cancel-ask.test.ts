import { afterEach, describe, expect, it, vi } from "vite-plus/test";

import { cancelAskAvailable } from "./cancel-ask";

describe("cancelAskAvailable", () => {
    afterEach(() => {
        vi.useRealTimers();
    });

    it("stays off until the privacy notice for the answer takes effect", () => {
        vi.useFakeTimers();
        vi.setSystemTime(Date.UTC(2027, 0, 14, 23, 59, 59));
        expect(cancelAskAvailable()).toBe(false);
        vi.setSystemTime(Date.UTC(2027, 0, 15));
        expect(cancelAskAvailable()).toBe(true);
    });
});
