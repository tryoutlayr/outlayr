import { describe, expect, it } from "vite-plus/test";

import { scrubLabel } from "./import-ai-payload";

describe("scrubLabel", () => {
    it("strips a run of 4 or more digits", () => {
        expect(scrubLabel("Card ending 1234 purchase")).toBe("Card ending purchase");
    });

    it("strips a run of 4+ fullwidth digits", () => {
        expect(scrubLabel("Card ending ４５６７ purchase")).toBe("Card ending purchase");
    });
});
