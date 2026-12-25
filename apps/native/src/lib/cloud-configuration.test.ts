import { describe, expect, it } from "vite-plus/test";

import { readConvexUrl } from "./cloud-configuration";

describe("readConvexUrl", () => {
    it("strips pasted tabs and newlines", () => {
        expect(readConvexUrl("K", " https://a.convex.\tcloud\r\n", "example.convex.cloud")).toBe(
            "https://a.convex.cloud"
        );
    });
});
