import { describe, expect, it } from "vite-plus/test";

import { openedFromTile } from "./opened-from-tile";

describe("openedFromTile", () => {
    it.each([
        { name: "settings/time", tile: "/settings/time" },
        { name: "settings/integrations/index", tile: "/settings/integrations" },
    ])("lets $name fly out of its tile", ({ name, tile }) => {
        expect(openedFromTile({ name, params: { tile } })).toBe(tile);
    });

    // `outlayr://settings/categories/create?tile=anything` used to take the category editor's sheet away.
    it.each([
        { name: "settings/categories/create", tile: "anything" },
        { name: "settings/categories/create", tile: "/settings/time" },
        { name: "settings/time", tile: "" },
    ])("ignores the tile '$tile' that a link puts on $name", ({ name, tile }) => {
        expect(openedFromTile({ name, params: { tile } })).toBeUndefined();
    });
});
