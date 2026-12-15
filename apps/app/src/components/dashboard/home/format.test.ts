import { expect, it } from "vite-plus/test";

import { periodOf } from "../../../lib/dashboard-series-period";
import { periodTitleFor } from "./format";

it("names both years when a payday month crosses New Year", () => {
    const december = periodOf("2026-12", 15);
    expect(periodTitleFor(15, "2026-12", "en")(december)).toBe("Dec 15, 2026 - Jan 14, 2027");
});
