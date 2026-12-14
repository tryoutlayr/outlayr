const STRIPE_ZERO_DECIMAL = new Set(["CLP", "JPY", "KRW", "PYG", "VND", "XAF", "XOF"]);
const STRIPE_THREE_DECIMAL = new Set(["JOD"]);

export function stripeMinorUnits({ amount, currency }: { readonly amount: number; readonly currency: string }) {
    if (STRIPE_ZERO_DECIMAL.has(currency)) {
        return Math.round(amount);
    }
    return Math.round(amount * (STRIPE_THREE_DECIMAL.has(currency) ? 1000 : 100));
}

export function stripeMajorUnits(minor: number, currency: string) {
    if (STRIPE_ZERO_DECIMAL.has(currency)) {
        return minor;
    }
    return minor / (STRIPE_THREE_DECIMAL.has(currency) ? 1000 : 100);
}
