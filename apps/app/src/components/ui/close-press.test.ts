import { describe, expect, it } from "vite-plus/test";

import { isEcho } from "./close-press";

const rect = { bottom: 140, left: 100, right: 200, top: 100 };
const surface = (state: { connected?: boolean; closed?: boolean } = {}) => ({
    dataset: state.closed ? { closed: "" } : {},
    isConnected: state.connected ?? true,
});
const press = (timeStamp: number, clientX = 150, clientY = 120) => ({ clientX, clientY, timeStamp });

describe("isEcho", () => {
    it("drops a quick second press on the control that unmounted its dialog", () => {
        expect(isEcho({ at: 1000, rect, surface: surface({ connected: false }) }, press(1200))).toBe(true);
    });

    it("drops it while the dialog is still animating out", () => {
        expect(isEcho({ at: 1000, rect, surface: surface({ closed: true }) }, press(1100))).toBe(true);
    });

    it("keeps a second press on a dialog that stayed open, such as Save on an invalid form", () => {
        expect(isEcho({ at: 1000, rect, surface: surface() }, press(1100))).toBe(false);
    });

    it("keeps a quick press elsewhere, such as reopening from another button", () => {
        expect(isEcho({ at: 1000, rect, surface: surface({ connected: false }) }, press(1100, 40, 40))).toBe(false);
    });

    it("keeps a press on the same spot once the double-press window has passed", () => {
        expect(isEcho({ at: 1000, rect, surface: surface({ connected: false }) }, press(1600))).toBe(false);
    });
});
