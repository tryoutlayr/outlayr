import { describe, expect, it } from "vite-plus/test";

import { routeOf } from "./hand-off";

const pdf = () => new File([], "Statement.pdf", { type: "application/pdf" });
const json = () => new File([], "churupitos-2026-12-28.json", { type: "application/json" });

describe("routeOf", () => {
    it("routes by name when no source is selected", () => {
        expect(routeOf(pdf())).toBe("/import/file");
        expect(routeOf(json())).toBe("/import/churupitos");
    });

    it("routes a picked file to the selected source's own flow", () => {
        expect(routeOf(pdf(), "moneyPro")).toBe("/import/money-pro");
        expect(routeOf(pdf(), "pdf")).toBe("/import/file");
    });
});
