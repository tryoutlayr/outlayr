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

    it("includes the payment fields but never the private profile name", () => {
        const text = paymentRequestShareText({ ...LINES, profile: PROFILE });
        expect(text).toContain("Bs. 30.000,00");
        expect(text).toContain("Pago Móvil");
        expect(text).toContain("Banco: Banesco");
        expect(text).toContain("Documento: V-00.000.000");
        expect(text).toContain("Teléfono: 0412 000 0000");
        expect(text).not.toContain("Personal");
    });

    it("drops blank fields rather than emitting dangling labels", () => {
        const text = paymentRequestShareText({
            ...LINES,
            profile: {
                ...PROFILE,
                fields: [
                    { label: "Banco", value: "Banesco" },
                    { label: "Alias", value: " " },
                    { label: "", value: "orphan" },
                ],
            },
        });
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
