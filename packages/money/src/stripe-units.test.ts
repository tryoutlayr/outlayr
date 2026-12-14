import { describe, expect, it } from "vite-plus/test";

import { stripeMinorUnits } from "./stripe-units";

describe("stripeMinorUnits", () => {
    it("follows Stripe's decimals, not ISO's", () => {
        expect(stripeMinorUnits({ amount: 7.99, currency: "USD" })).toBe(799);
        expect(stripeMinorUnits({ amount: 3760, currency: "CLP" })).toBe(3760);
        expect(stripeMinorUnits({ amount: 1.5, currency: "JOD" })).toBe(1500);
        expect(stripeMinorUnits({ amount: 45_300, currency: "ARS" })).toBe(4_530_000);
    });

    it("does not drift on amounts binary floats cannot hold", () => {
        expect(stripeMinorUnits({ amount: 4.07, currency: "USD" })).toBe(407);
        expect(stripeMinorUnits({ amount: 1.1, currency: "USD" })).toBe(110);
    });
});
