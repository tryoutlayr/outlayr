import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { describe, expect, it } from "vite-plus/test";

import { anonymizeCsv, anonymizeXlsx } from "./anonymize";
import type { Anonymized } from "./anonymize";

const RIAL_HEADER =
    "Fecha,Hora,Tipo,Categoría,Subcategoría,Descripción,Cuenta,Monto (Bs),Monto (USD),Compartido,Tu parte (Bs),Tu parte (USD),Tasa,Moneda,Comprobante";

const written = (result: Anonymized) => {
    if (!result.ok) {
        throw new Error(result.reason);
    }
    return result.bytes;
};

const csvText = (lines: readonly string[]) => strFromU8(written(anonymizeCsv(strToU8(lines.join("\r\n")))));

const workbook = (sheet: string, extra: Record<string, string> = {}) =>
    zipSync(
        Object.fromEntries(
            Object.entries({
                "[Content_Types].xml": "<Types/>",
                "xl/workbook.xml": '<workbook><sheets><sheet name="Gastos de Lucía" r:id="rId1"/></sheets></workbook>',
                "xl/worksheets/sheet1.xml": `<worksheet><sheetData>${sheet}</sheetData></worksheet>`,
                ...extra,
            }).map(([path, xml]) => [path, strToU8(xml)])
        )
    );

const inline = (reference: string, text: string) => `<c r="${reference}" t="inlineStr"><is><t>${text}</t></is></c>`;
const TU_CAJA_HEADER = `<row r="1">${["Nombre", "Monto", "Fecha", "Categoría", "Tipo", "Cuenta", "Estado"]
    .map((title, index) => inline(`${String.fromCodePoint(65 + index)}1`, title))
    .join("")}</row>`;

const xlsxText = (bytes: Uint8Array) =>
    Object.values(unzipSync(bytes))
        .map((part) => strFromU8(part))
        .join("\n");

describe(anonymizeCsv, () => {
    it("replaces names in a sparse row with a multiline note, however short", () => {
        const text = csvText([
            RIAL_HEADER,
            '2026-01-05,12:00,Egreso,,,"Alice, ""Smith""\r\nHospital Li Wu",Banco Azul,,12.00,,,,,USD,',
        ]);
        expect(text).not.toMatch(/Alice|Smith|Hospital|\bLi\b|\bWu\b|Azul/u);
        expect(text).toContain("12:00");
    });

    it("never writes an amount as it was", () => {
        const text = csvText([RIAL_HEADER, "2026-01-05,09:00,Egreso,Casa,,Pan,Efectivo,,0.01,No,,1,1.00,USD,"]);
        expect(text).not.toMatch(/,0\.01,|,1,1\.00/u);
    });

    it("keeps accounts that differ only in spacing apart", () => {
        const text = csvText([
            RIAL_HEADER,
            "2026-01-05,09:00,Egreso,Casa,,Pan,Banco Azul,,5.00,No,,5.00,1.00,USD,",
            "2026-01-06,09:00,Egreso,Casa,,Pan,Banco  Azul,,5.00,No,,5.00,1.00,USD,",
        ]);
        const accounts = text
            .split("\r\n")
            .slice(1)
            .map((line) => line.split(",")[6]);
        expect(new Set(accounts).size).toBe(2);
    });

    it("refuses a file whose first row is not a header it knows", () => {
        expect(anonymizeCsv(strToU8("2026-01-05,09:00,Egreso,Casa,,Ana Pérez,Efectivo,,5.00")).ok).toBeFalsy();
    });
});

describe(anonymizeXlsx, () => {
    it("drops formulas, sheet names and document properties, and scrambles numbers in text columns", () => {
        const bytes = written(
            anonymizeXlsx(
                workbook(
                    `${TU_CAJA_HEADER}<row r="2"><c r="A2"><f>IF(1,87654,"Alberto")</f><v>87654</v></c><c r="B2"><v>0.01</v></c>${inline("C2", "2026-12-03")}${inline("D2", "Comida")}${inline("E2", "Gasto")}${inline("F2", "Cuenta de Rachel")}${inline("G2", "completed")}</row>`,
                    { "docProps/core.xml": "<cp:coreProperties><dc:creator>Lucinda</dc:creator></cp:coreProperties>" }
                )
            )
        );
        expect(xlsxText(bytes)).not.toMatch(/Alberto|Lucinda|Lucía|Rachel|87654|>0\.01</u);
    });

    it("refuses workbooks with parts it cannot read through", () => {
        expect(anonymizeXlsx(workbook(TU_CAJA_HEADER, { "xl/worksheets/sheet2.xml": "<worksheet/>" })).ok).toBeFalsy();
        expect(anonymizeXlsx(workbook(TU_CAJA_HEADER, { "docProps/custom.xml": "<Properties/>" })).ok).toBeTruthy();
        expect(
            anonymizeXlsx(workbook(TU_CAJA_HEADER, { "xl/worksheets/_rels/sheet1.xml.rels": "<Relationships/>" })).ok
        ).toBeFalsy();
    });
});
