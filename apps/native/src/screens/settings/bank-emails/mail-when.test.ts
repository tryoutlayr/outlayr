import { expect, test } from "vite-plus/test";

import { mailWhen } from "./mail-when";

test("names an email's day across the new year without mistaking an old one for a recent one", () => {
    const now = new Date(2027, 0, 1, 0, 30).getTime();
    const when = (...at: [number, number, number, number]) => mailWhen(new Date(...at).getTime(), now, true, "en");
    expect(when(2026, 11, 31, 23)).toBe("Yesterday");
    expect(when(2026, 11, 29, 9)).toBe("Tue, 29 Dec");
    expect(when(2026, 0, 5, 9)).toBe("Mon, 5 Jan 2026");
});
