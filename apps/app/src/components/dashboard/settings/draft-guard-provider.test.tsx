// @vitest-environment jsdom
import { act, useState } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vite-plus/test";

import { useDirtyGuard, useDraftGuard } from "./draft-guard";
import { SettingsDraftProvider } from "./draft-guard-provider";

const blocker = vi.hoisted(() =>
    vi.fn((_options: { disabled: boolean; shouldBlockFn: () => boolean }) => ({ status: "idle" }))
);

vi.mock("@tanstack/react-router", () => ({ useBlocker: blocker, useLocation: () => "/settings/categories" }));
vi.mock("react-intlayer", () => ({ useIntlayer: () => ({ account: {}, frame: {} }) }));
vi.mock("./dialog-footer", () => ({
    SettingsConfirmDialog: ({ onAction, open }: { onAction: () => void; open: boolean }) =>
        open ? <button aria-label="discard" id="discard" onClick={onAction} type="button" /> : null,
}));

function Editor() {
    const [dirty, setDirty] = useState(true);
    useDirtyGuard({ dirty });
    const { guard } = useDraftGuard();
    return dirty ? (
        <button aria-label="close" id="close" onClick={() => guard(() => setDirty(false))} type="button" />
    ) : (
        <button aria-label="edit" id="edit" onClick={() => setDirty(true)} type="button" />
    );
}

it("still blocks navigation for a new draft after discarding an editor on the same URL", () => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    const node = document.createElement("div");
    const root = createRoot(node);
    try {
        act(() =>
            root.render(
                <SettingsDraftProvider>
                    <Editor />
                </SettingsDraftProvider>
            )
        );
        for (const id of ["close", "discard", "edit"]) {
            const button = node.querySelector<HTMLButtonElement>(`#${id}`);
            expect(button).not.toBeNull();
            act(() => button?.click());
        }
        const options = blocker.mock.lastCall?.[0];
        expect(options?.disabled).toBe(false);
        expect(options?.shouldBlockFn()).toBe(true);
    } finally {
        act(() => root.unmount());
        vi.unstubAllGlobals();
    }
});
