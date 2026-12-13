import { describe, expect, it } from "vite-plus/test";

import type { CalculatorProfile } from "@/data/calculator-profiles";

import { calculatorCardLayout } from "./calculator-card";
import { amountOnlyShareText, paymentRequestShareText, shareAmounts } from "./calculator-share";

const PROFILE: CalculatorProfile = {
    fields: [
        { label: "Banco", value: "Banesco" },
        { label: "Documento", value: "V-00.000.000" },
        { label: "Teléfono", value: "0412 000 0000" },
    ],
    id: "personal",
    method: "Pago Móvil",
    name: "Personal",
};

const LINES = {
    amountLine: "Bs. 30.000,00",
    conversionLine: "25,00 USD a Bs. 1.200,00 por USD",
    heading: "Solicitud de pago",
    rateLine: "Tasa personalizada · 1 USD = Bs. 1.200,00",
};

describe("calculator sharing", () => {
    it("keeps Pago Móvil in bolívares after swapping without changing an amount-only or global share", () => {
        const dollars = { amount: 25, code: "USD" };
        const bolivars = { amount: 30_000, code: "VES" };
        const swapped = { top: bolivars, bottom: dollars };
        expect(shareAmounts(swapped, PROFILE.method)).toStrictEqual({ payment: bolivars, equivalent: dollars });
        expect(shareAmounts({ top: dollars, bottom: bolivars }, PROFILE.method).payment).toStrictEqual(bolivars);
        expect(shareAmounts(swapped).payment).toStrictEqual(dollars);
        expect(shareAmounts(swapped, "Bank transfer").payment).toStrictEqual(dollars);
    });

    it("shares only the amount and its quote by default", () => {
        const text = amountOnlyShareText(LINES.amountLine, LINES.conversionLine);
        expect(text).toBe("Bs. 30.000,00\n25,00 USD a Bs. 1.200,00 por USD");
        expect(text).not.toContain(PROFILE.name);
    });

    it("makes a saved name-only bank pasteable with a single amount and no private profile label", () => {
        const text = paymentRequestShareText({ ...LINES, profile: PROFILE });
        expect(text).toBe("0134 Banesco\nV-00000000\n04120000000\nBs. 30.000,00");
    });

    it("retains the chosen code, document type and phone without duplicating the bank prefix", () => {
        const text = paymentRequestShareText({
            ...LINES,
            profile: {
                ...PROFILE,
                fields: [
                    { label: "Bank", value: "0102 Banco de Venezuela" },
                    { label: "ID", value: "J-12345678-9" },
                    { label: "Phone", value: "+58 (414) 123-4567" },
                    { label: "Concepto", value: "Compra" },
                ],
            },
        });
        expect(text).toBe("0102 Banco de Venezuela\nJ-12345678-9\n04141234567\nBs. 30.000,00\nConcepto: Compra");
    });

    it("requires a code for an unlisted bank and never guesses one from a partial match", () => {
        const share = (bank: string) =>
            paymentRequestShareText({
                ...LINES,
                profile: { ...PROFILE, fields: [{ label: "Banco", value: bank }, ...PROFILE.fields.slice(1)] },
            });
        expect(share("Ban")).toBeNull();
        expect(share("0134 Banco de Venezuela")).toBeNull();
        expect(share("0999 Banesco")).toBeNull();
        expect(share("0999")).toMatch(/^0999\n/u);
        expect(share("BNC")).toMatch(/^0191 Banco Nacional de Crédito\n/u);
    });

    it("preserves the conversion and omits blank fields for other payment methods", () => {
        const text = paymentRequestShareText({
            ...LINES,
            profile: {
                ...PROFILE,
                method: "Transferencia",
                fields: [
                    { label: "Banco", value: "Banesco" },
                    { label: "Alias", value: " " },
                    { label: "", value: "orphan" },
                ],
            },
        });
        expect(text).toContain(LINES.conversionLine);
        expect(text).toContain("Banco: Banesco");
        expect(text).not.toContain("Alias");
        expect(text).not.toContain("orphan");
    });

    it("keeps the profile name out of the image card too", () => {
        const layout = calculatorCardLayout({ ...LINES, profile: PROFILE });
        const written = layout.texts.map((entry) => entry.text).join("\n");
        expect(written).toContain("Bs. 30.000,00");
        expect(written).toContain("Banesco");
        expect(written).not.toContain("Personal");
    });

    it("keeps the entire payment destination on the image even for long links", () => {
        const link = "https://example.com/payment/request/0123456789abcdef9876543210";
        const profile = { ...PROFILE, fields: [{ label: "Link", value: link }] };
        const layout = calculatorCardLayout({ ...LINES, profile });
        expect(layout.texts.map(({ text }) => text).join("")).toContain(link);
    });
});
