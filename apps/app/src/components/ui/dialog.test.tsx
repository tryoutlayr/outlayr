// @vitest-environment jsdom
import { startTransition } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, onTestFinished, vi } from "vite-plus/test";

import { Dialog, DialogContent, DialogTitle } from "./dialog";

// Motion measures boxes, which this document does not have.
vi.mock("@/components/ui/popup-motion", () => ({ popupMotion: null }));

/** Long enough for React to hand the thread back before it commits, as it does on a slow phone. */
function Slow() {
    const end = performance.now() + 12;
    while (performance.now() < end) {
        // Hold the thread.
    }
    return null;
}

it("puts the dialog in the top layer with all that places it when React pauses before it commits", async () => {
    vi.stubGlobal(
        "ResizeObserver",
        class {
            disconnect() {}
            observe() {}
            unobserve() {}
        }
    );
    const root = createRoot(document.createElement("div"));
    onTestFinished(() => {
        root.unmount();
        vi.unstubAllGlobals();
    });
    startTransition(() =>
        root.render(
            <Dialog open>
                <DialogContent showCloseButton={false} variant="inset">
                    <DialogTitle>Limit reached</DialogTitle>
                    <Slow />
                    <Slow />
                    <Slow />
                </DialogContent>
            </Dialog>
        )
    );
    const dialog = await vi.waitFor(() => {
        const found = document.querySelector("[role=dialog]");
        expect(found).not.toBeNull();
        return found;
    });
    const outermost = [...document.body.children].find((each) => each.contains(dialog));
    expect(outermost?.getAttribute("popover")).toBe("manual");
});
