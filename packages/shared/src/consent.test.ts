import { expect, test } from "vite-plus/test";

import { productNewsOnByDefault } from "./consent";

test.each(["DE", "gb", "GF", "NO", "CA", "au", "CH", "JP", "KR", "CO", null, undefined, "", "ZZ", "USA"])(
    "product news requires opt-in for %s",
    (code) => {
        expect(productNewsOnByDefault(code)).toBeFalsy();
    }
);

test.each(["US", "ve", "BR", "NZ"])("product news starts on for %s", (code) => {
    expect(productNewsOnByDefault(code)).toBeTruthy();
});
