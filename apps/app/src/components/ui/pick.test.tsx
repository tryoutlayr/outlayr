// @vitest-environment jsdom
import { act } from "react";
import type { ComponentProps } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, onTestFinished, vi } from "vite-plus/test";

import { Pick as PickField } from "./pick";

const none = () => "";
vi.mock("react-intlayer", () => ({
    useIntlayer: () => ({
        pick: {
            count: none,
            create: none,
            currencyCount: none,
            noneCalled: none,
            noneNoun: none,
            search: { value: "Search" },
        },
    }),
}));
vi.mock("@/components/ui/glass", () => ({ GlassBackdrop: () => null }));
// Motion measures boxes, which this document does not have.
vi.mock("@/components/ui/popup-motion", () => ({ highlightList: null, popupMotion: null }));

type Props = Pick<ComponentProps<typeof PickField>, "onCreate" | "onPick">;

/** Opens a searchable pick, types in its search field, and hands over the ways to act on its list. */
async function typed(text: string, props: Props) {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    const node = document.createElement("div");
    document.body.append(node);
    const root = createRoot(node);
    const options = Array.from({ length: 9 }, (_, index) => ({ label: `Category ${index}`, value: `${index}` }));
    onTestFinished(async () => {
        await act(async () => root.unmount());
        node.remove();
        vi.unstubAllGlobals();
    });
    await act(async () => root.render(<PickField {...props} options={options} value={null} />));
    await act(async () => node.querySelector("button")?.click());
    const field = document.querySelector("input");
    await act(async () => {
        field?.focus();
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(field, text);
        field?.dispatchEvent(new InputEvent("input", { bubbles: true, data: text }));
    });
    return {
        enter: (keyCode = 13) =>
            act(async () =>
                field?.dispatchEvent(
                    new KeyboardEvent("keydown", { bubbles: true, cancelable: true, key: "Enter", keyCode })
                )
            ),
        point: (type: "pointermove" | "pointerout", row: number) =>
            act(async () => {
                const rows = [...document.querySelectorAll("[role=option]")];
                rows[row]?.dispatchEvent(
                    new PointerEvent(type, { bubbles: true, clientX: 9, relatedTarget: document.body })
                );
            }),
    };
}

/** Safari confirms a composition with an Enter that is no longer `isComposing`. It used to create a category. */
it("does not create an option from the Enter that confirms an IME composition", async () => {
    const onCreate = vi.fn();
    const { enter } = await typed("東京", { onCreate, onPick: vi.fn() });
    await enter(229);
    expect(onCreate).not.toHaveBeenCalled();
    await enter();
    expect(onCreate).toHaveBeenCalledExactlyOnceWith("東京");
});

/** The kit keeps the row the pointer crossed last, so Enter saved a category nobody asked for. */
it("picks the typed match, not a row the pointer crossed on its way out", async () => {
    const onPick = vi.fn();
    const { enter, point } = await typed("Category", { onPick });
    await point("pointermove", 5);
    await point("pointerout", 5);
    await enter();
    expect(onPick).toHaveBeenCalledExactlyOnceWith("0");
});
