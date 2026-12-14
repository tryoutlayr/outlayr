import { describe, expect, it } from "vite-plus/test";

import { wholePercentFormat } from "./percent-format";

describe("wholePercentFormat", () => {
    it("writes the percent the way the number locale does", () => {
        expect(wholePercentFormat("en-US")(0.37)).toBe("37%");
        expect(wholePercentFormat("de-DE")(0.37)).toBe("37 %");
        expect(wholePercentFormat("de-DE")(11.667)).toBe("1.167 %");
    });

    it("never shows a negative zero for a share that rounds away", () => {
        expect(wholePercentFormat("en-US")(-0.004)).toBe("0%");
        expect(wholePercentFormat("en-US", "exceptZero")(-0.004)).toBe("0%");
    });

    it("rounds a tie like Math.round, so it lands on the same side as the thresholds", () => {
        expect(wholePercentFormat("en-US", "exceptZero")(-0.125)).toBe("-12%");
        expect(wholePercentFormat("en-US", "exceptZero")(0.125)).toBe("+13%");
    });
});
