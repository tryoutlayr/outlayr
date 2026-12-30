import { expect, it } from "vite-plus/test";

import { glassFreezes } from "./load";

// Chrome on a Linux desktop froze on the first glass of onboarding. Android phones say Linux too,
// and a check that matched them would take the glass off every one.
it.each([
    ["Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36", true],
    [
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36",
        true,
    ],
    [
        "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Mobile Safari/537.36",
        false,
    ],
])("keeps the glass off where it froze: %s", (agent, freezes) => {
    expect(glassFreezes(agent)).toBe(freezes);
});
