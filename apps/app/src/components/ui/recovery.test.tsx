// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vite-plus/test";

import { useRecovery } from "./recovery";

vi.mock("react-intlayer", () => ({ useIntlayer: () => ({}) }));

function Action() {
    const recovery = useRecovery();
    return (
        <button disabled={recovery.blocked} onClick={() => recovery.rateLimit(10)} type="button">
            Save
        </button>
    );
}

it("releases the action when the deadline passes before the effect runs", () => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    const now = vi.spyOn(Date, "now").mockReturnValue(100);
    const node = document.createElement("div");
    const root = createRoot(node);
    try {
        act(() => root.render(<Action />));
        const button = node.querySelector("button");
        act(() => {
            button?.click();
            now.mockReturnValue(111);
        });
        expect(button?.disabled).toBe(false);
    } finally {
        act(() => root.unmount());
        now.mockRestore();
        vi.unstubAllGlobals();
    }
});
