import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import { SHEET_LEAVES_MS, sheetLeave } from "./sheet-leave";

beforeEach(() => {
    vi.useFakeTimers();
});

afterEach(() => {
    vi.useRealTimers();
});

describe("sheet leave", () => {
    it("lets the account in once, when the platform has taken the sheet away", () => {
        const close = vi.fn();
        const activate = vi.fn();
        const leave = sheetLeave(close);
        const gone = leave.present();

        leave.onActivate(activate);
        expect(close).toHaveBeenCalledOnce();
        expect(activate).not.toHaveBeenCalled();

        gone();
        expect(activate).toHaveBeenCalledOnce();
        vi.advanceTimersByTime(SHEET_LEAVES_MS);
        expect(activate).toHaveBeenCalledOnce();
    });

    // Without the timer a dismissal that is never reported leaves the person behind the cover for good.
    it("lets the account in when the sheet never says it has gone", () => {
        const activate = vi.fn();
        const leave = sheetLeave(vi.fn());
        leave.present();

        leave.onActivate(activate);
        vi.advanceTimersByTime(SHEET_LEAVES_MS - 1);
        expect(activate).not.toHaveBeenCalled();
        vi.advanceTimersByTime(1);
        expect(activate).toHaveBeenCalledOnce();
    });

    it("lets the account in at once when the sheet was swiped away while the sign-in ran", () => {
        const close = vi.fn();
        const activate = vi.fn();
        const leave = sheetLeave(close);
        leave.present()();

        leave.onActivate(activate);
        expect(activate).toHaveBeenCalledOnce();
        expect(close).not.toHaveBeenCalled();
    });
});
