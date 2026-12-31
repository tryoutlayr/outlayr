// @vitest-environment jsdom
import { act, useState } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";

import { NumberField, useNumberDraft } from "./number-input";

vi.mock("react-intlayer", () => ({
    useIntlayer: () => ({ decrease: { value: "Decrease" }, increase: { value: "Increase" } }),
    useLocale: () => ({ locale: "en" }),
}));

const saved: number[] = [];
let node: HTMLElement;
let unmount: () => void;

function Form() {
    const [day, setDay] = useState(31);
    const [card, setCard] = useState(true);
    const draft = useNumberDraft();
    return (
        <form
            onSubmit={(event) => {
                event.preventDefault();
                if (!draft.held()) {
                    saved.push(day);
                }
            }}
        >
            {card ? (
                <NumberField
                    error="range"
                    label="Day"
                    max={31}
                    min={1}
                    onDraft={draft.report}
                    onValue={setDay}
                    value={day}
                />
            ) : null}
            <button aria-label="Card" onClick={() => setCard(!card)} type="button" />
        </form>
    );
}

beforeEach(async () => {
    vi.useFakeTimers({ toFake: ["performance"] });
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    // jsdom has no layout, so here a field is always in view.
    HTMLElement.prototype.scrollIntoView = () => undefined;
    saved.length = 0;
    node = document.createElement("div");
    document.body.append(node);
    const root = createRoot(node);
    unmount = () => act(() => root.unmount());
    await act(async () => root.render(<Form />));
});

afterEach(() => {
    unmount();
    node.remove();
    vi.unstubAllGlobals();
    vi.useRealTimers();
});

const field = () => node.querySelector("input");
const type = (text: string) =>
    act(async () => {
        const input = field();
        input?.focus();
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(input, text);
        input?.dispatchEvent(new InputEvent("input", { bubbles: true, data: text.slice(-1), inputType: "insertText" }));
    });
const press = (key: string) =>
    act(async () => {
        for (const name of ["keydown", "keyup"]) {
            field()?.dispatchEvent(new KeyboardEvent(name, { bubbles: true, cancelable: true, code: key, key }));
        }
    });
const click = (label: string) =>
    act(async () => node.querySelector<HTMLButtonElement>(`button[aria-label=${label}]`)?.click());
const submit = () => act(async () => node.querySelector("form")?.requestSubmit());

it("saves a corrected day only by a press that begins once it has been on screen", async () => {
    const begin = (event: Event) => window.dispatchEvent(event);
    await type("0");
    await act(async () => field()?.blur());
    expect(field()?.value).toBe("1");
    // The press that corrected it, held for a while.
    vi.advanceTimersByTime(900);
    await submit();
    // An Enter that is still down.
    vi.advanceTimersByTime(900);
    begin(new KeyboardEvent("keydown", { key: "Enter", repeat: true }));
    await submit();
    expect(saved).toEqual([]);
    expect(document.activeElement).toBe(field());

    begin(new Event("pointerdown"));
    await submit();
    expect(saved).toEqual([1]);
});

it("refuses a double press", async () => {
    await type("99");
    await submit();
    vi.advanceTimersByTime(200);
    window.dispatchEvent(new Event("pointerdown"));
    await submit();
    expect(saved).toEqual([]);
    expect(field()?.value).toBe("31");
    vi.advanceTimersByTime(500);
    window.dispatchEvent(new Event("pointerdown"));
    await submit();
    expect(saved).toEqual([31]);
});

it("corrects the day when the save comes from clicks that send no other event", async () => {
    await type("99");
    await submit();
    expect(saved).toEqual([]);
    expect(field()?.value).toBe("31");
    vi.advanceTimersByTime(700);
    await submit();
    expect(saved).toEqual([31]);
});

it("lets go when End or a click-only step brings back the day the field already had", async () => {
    await type("99");
    await press("End");
    expect(field()?.value).toBe("31");
    await submit();
    expect(saved).toEqual([31]);

    await type("99");
    await click("Decrease");
    expect(field()?.value).toBe("31");
    await submit();
    expect(saved).toEqual([31, 31]);
});

it("lets go when the field leaves the form with an unfinished day", async () => {
    await type("99");
    await click("Card");
    await click("Card");
    expect(field()?.value).toBe("31");
    await submit();
    expect(saved).toEqual([31]);
});
