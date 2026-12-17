import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vite-plus/test";

import { DATA_TABS } from "./data/tabs";
import { SECTION_GROUPS, SECTION_IDS } from "./directory";
import { matchesSearch, normalizeSearch, SETTING_FIELD_IDS } from "./registry";

describe("settings directory", () => {
    it("keeps the four ordered groups and all fifteen destinations", () => {
        expect(SECTION_GROUPS).toStrictEqual([
            ["profile", "account", "invite", "about"],
            ["preferences", "time", "currency", "notifications", "email"],
            ["categories", "connections", "sync", "data"],
            ["plan", "usage"],
        ]);
        expect(SECTION_GROUPS.flat()).toStrictEqual([...SECTION_IDS]);
    });
});

describe("settings search matching", () => {
    it("ignores case and accents", () => {
        expect(normalizeSearch("Configuración")).toBe("configuracion");
        expect(matchesSearch("CONFIGURACION", "Configuración", [])).toBe(true);
    });

    it("matches a field alias as well as its label", () => {
        expect(matchesSearch("month start", "Month", ["month start", "first day of month"])).toBe(true);
        expect(matchesSearch("first day", "Month", ["month start", "first day of month"])).toBe(true);
        expect(matchesSearch("cents", "Show cents", ["decimals"])).toBe(true);
        expect(matchesSearch("bank sync", "Banks", ["bank sync", "banks"])).toBe(true);
        expect(matchesSearch("nonexistent", "Month", ["month start"])).toBe(false);
    });
});

it("does not offer a search field without a destination marker", () => {
    const registry = readFileSync(join(import.meta.dirname, "registry.ts"), "utf-8");
    const fields = [...registry.matchAll(/\bfield\(\s*"([^"]+)"/gu)].map((match) => match[1]);
    const screens = readdirSync(import.meta.dirname, { encoding: "utf-8", recursive: true })
        .filter((file) => file.endsWith(".tsx"))
        .map((file) => readFileSync(join(import.meta.dirname, file), "utf-8"))
        .join("\n");
    const markers = new Set([...screens.matchAll(/\bfield(?:=|: )"([^"]+)"/gu)].map((match) => match[1]));
    for (const [key, id] of Object.entries(SETTING_FIELD_IDS)) {
        if (
            screens.includes(`field={SETTING_FIELD_IDS.${key}}`) ||
            screens.includes(`field: SETTING_FIELD_IDS.${key},`)
        ) {
            markers.add(id);
        }
    }
    if (screens.includes("data-setting-field={`data.")) {
        for (const tab of DATA_TABS) {
            markers.add(`data.${tab}`);
        }
    }
    expect(fields.filter((id) => !markers.has(id))).toStrictEqual([]);
});
