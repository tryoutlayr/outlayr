import { expect, it } from "vite-plus/test";

import { missingFile } from "./headers";

it("answers missing static files with a short plain 404 but keeps pages and dotted slugs HTML", () => {
    expect(missingFile("/meta.json")).toBe(true);
    expect(missingFile("/es/meta.json")).toBe(true);
    expect(missingFile("/missing-page")).toBe(false);
    expect(missingFile("/blog/v2.0-notes")).toBe(false);
});
