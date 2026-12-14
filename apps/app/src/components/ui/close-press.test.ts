import { describe, expect, it } from "vite-plus/test";

import { isEcho } from "./close-press";

const rect = { bottom: 140, left: 100, right: 200, top: 100 };
const surface = (state: { connected?: boolean; closed?: boolean } = {}) => ({
    dataset: state.closed ? { closed: "" } : {},
    isConnected: state.connected ?? true,
});
interface Portal {
    contains: (other: Portal | null) => boolean;
}
const layer = (...inside: Portal[]): Portal => ({ contains: (other) => other !== null && inside.includes(other) });
const press = (timeStamp: number, over: { layer?: Portal | null; x?: number } = {}) => ({
    clientX: over.x ?? 150,
    clientY: 120,
    layer: over.layer ?? null,
    timeStamp,
});

describe("isEcho after a press that closed its dialog", () => {
    const inDialog = (state: Parameters<typeof surface>[0]) => ({
        at: 1000,
        layer: null,
        rect,
        surface: surface(state),
    });

    it("drops a quick second press once the dialog unmounted", () => {
        expect(isEcho(inDialog({ connected: false }), press(1200))).toBe(true);
    });

    it("drops it while the dialog is still animating out", () => {
        expect(isEcho(inDialog({ closed: true }), press(1100))).toBe(true);
    });

    it("keeps a second press on a dialog that stayed open, such as Save on an invalid form", () => {
        expect(isEcho(inDialog({}), press(1100))).toBe(false);
    });

    it("keeps a quick press elsewhere, such as reopening from another button", () => {
        expect(isEcho(inDialog({ connected: false }), press(1100, { x: 40 }))).toBe(false);
    });

    it("keeps a press on the same spot once the double-press window has passed", () => {
        expect(isEcho(inDialog({ connected: false }), press(1600))).toBe(false);
    });
});

describe("isEcho after a press that opened a dialog", () => {
    const onPage = { at: 1000, layer: null, rect, surface: null };

    it("drops a quick second press that lands on the new dialog's backdrop", () => {
        expect(isEcho(onPage, press(1200, { layer: layer() }))).toBe(true);
    });

    it("keeps a second press that still reaches the page, such as a stepper pressed twice", () => {
        expect(isEcho(onPage, press(1200))).toBe(false);
    });

    it("keeps a deliberate later press outside, which still dismisses", () => {
        expect(isEcho(onPage, press(1600, { layer: layer() }))).toBe(false);
    });

    it("keeps a second press inside the dialog the control lives in", () => {
        const own = layer();
        expect(isEcho({ ...onPage, layer: own, surface: surface() }, press(1200, { layer: own }))).toBe(false);
    });

    it("drops a second press on a dialog opened from inside another", () => {
        const parent = layer();
        expect(isEcho({ ...onPage, layer: parent, surface: surface() }, press(1200, { layer: layer() }))).toBe(true);
    });

    it("keeps a press on the dialog that holds the control's nested one", () => {
        const nested = layer();
        expect(isEcho({ ...onPage, layer: nested, surface: surface() }, press(1200, { layer: layer(nested) }))).toBe(
            false
        );
    });
});
