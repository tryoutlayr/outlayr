import { describe, expect, it } from "vite-plus/test";

import { importFailedProperties } from "./import-failure";

describe("importFailedProperties", () => {
    it("never sends a name fragment as the extension", () => {
        const error = { detail: "not_zip", kind: "notBackup" };
        expect(importFailedProperties({ name: "Maria.Perez" }, error).file_extension).toBe("other");
        expect(importFailedProperties({ name: "gastos 2026.XLSX" }, error).file_extension).toBe(".xlsx");
        expect(importFailedProperties({ name: ".mmbackup" }, error).file_extension).toBe("none");
    });
});
