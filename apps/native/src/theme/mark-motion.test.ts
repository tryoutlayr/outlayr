import { describe, expect, it } from "vite-plus/test";

import { arrivalFrame, settleFrame } from "./mark-motion";

describe("frame builders run on the UI runtime", () => {
    it.each([
        ["arrivalFrame", arrivalFrame],
        ["settleFrame", settleFrame],
    ])("%s is workletized, so useAnimatedStyle can call it without a remote-function crash", (_name, fn) => {
        expect(fn).toHaveProperty("__workletHash", expect.any(Number));
    });
});
