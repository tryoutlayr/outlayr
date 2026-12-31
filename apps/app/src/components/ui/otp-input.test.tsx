// @vitest-environment jsdom
import { act, useState } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";

import { CodeInput } from "./otp-input";

const codes: string[] = [];
let node: HTMLElement;
let unmount: () => void;

function Code() {
    const [code, setCode] = useState("123456");
    return (
        <CodeInput
            aria-label="Code"
            onChange={(next) => {
                codes.push(next);
                setCode(next);
            }}
            value={code}
        />
    );
}

beforeEach(async () => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    codes.length = 0;
    node = document.createElement("div");
    document.body.append(node);
    const root = createRoot(node);
    unmount = () => act(() => root.unmount());
    await act(async () => root.render(<Code />));
});

afterEach(() => {
    unmount();
    node.remove();
    vi.unstubAllGlobals();
});

const fill = (value: string, event: Event) =>
    act(async () => {
        const input = node.querySelector("input");
        if (input) {
            input.value = value;
            input.dispatchEvent(event);
        }
    });

it("ignores a digit typed past a full code but takes a new code from autofill", async () => {
    await fill("123457", new InputEvent("input", { bubbles: true, data: "7", inputType: "insertText" }));
    expect(codes).toEqual([]);
    expect(node.querySelector("input")?.value).toBe("123456");

    await fill("123457", new Event("input", { bubbles: true }));
    expect(codes).toEqual(["123457"]);
});

it("reads the code out of a pasted sentence, and stays quiet when it is the one already there", async () => {
    const paste = (text: string) =>
        act(async () => {
            const event = new Event("paste", { bubbles: true, cancelable: true });
            Object.assign(event, { clipboardData: { getData: () => text } });
            node.querySelector("input")?.dispatchEvent(event);
        });
    await paste("Your code is 123456.");
    expect(codes).toEqual([]);
    await paste("It expires in 5 minutes. Your code is 654321.");
    await paste("Your code is \uFF11\uFF12\uFF13\uFF14\uFF15\uFF17.");
    expect(codes).toEqual(["654321", "123457"]);
});
