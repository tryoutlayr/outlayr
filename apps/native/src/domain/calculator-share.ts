import * as Schema from "effect/Schema";

import { pagoMovilDetails } from "./pago-movil";

export const PAGO_MOVIL = "Pago Móvil";

interface ShareAmount {
    amount: number;
    code: string;
}

export interface SharePair {
    top: ShareAmount;
    bottom: ShareAmount;
}

export const CalculatorShareFormat = Schema.Literals(["details", "text", "image"]);
export type CalculatorShareFormat = typeof CalculatorShareFormat.Type;

interface PaymentPreferences {
    method: string;
    preferredCurrency?: string | null;
    shareFormat?: CalculatorShareFormat;
}

export function suggestedCurrency(method: string): string | null {
    switch (method.trim().toLowerCase()) {
        case "zelle": {
            return "USD";
        }
        case "sepa": {
            return "EUR";
        }
        case "pix": {
            return "BRL";
        }
        default: {
            return null;
        }
    }
}

export function paymentCurrency(profile: PaymentPreferences | null) {
    if (!profile) {
        return null;
    }
    if (profile.method === PAGO_MOVIL) {
        return "VES";
    }
    // Missing on older profiles. An explicit null means the user chose the calculator's lower currency.
    return profile.preferredCurrency === undefined ? suggestedCurrency(profile.method) : profile.preferredCurrency;
}

export function defaultShareFormat(profile: PaymentPreferences | null): CalculatorShareFormat {
    return profile?.method === PAGO_MOVIL ? "text" : (profile?.shareFormat ?? "text");
}

export function shareAmounts(pair: SharePair, profile: PaymentPreferences | null = null) {
    const currency = paymentCurrency(profile);
    if (currency === pair.top.code) {
        return { payment: pair.top, equivalent: pair.bottom };
    }
    if (currency === null || currency === pair.bottom.code) {
        return { payment: pair.bottom, equivalent: pair.top };
    }
    return null;
}

export function shareAmountIssue(amounts: ReturnType<typeof shareAmounts>, hasQuote: boolean, requesting: boolean) {
    if (!amounts) {
        return "currencyMissing";
    }
    if (!hasQuote || (requesting && amounts.payment.amount < 0)) {
        return "positiveAmount";
    }
    return amounts.payment.amount === 0 ? "roundedZero" : null;
}

export interface ShareablePaymentDetails {
    fields: readonly { label: string; value: string }[];
    method: string;
    /** Never read: kept in the type so a caller can pass the stored profile straight through. */
    name?: string;
}

export interface PaymentShareInput {
    mode?: CalculatorShareFormat;
    amountLine: string;
    conversionLine: string;
    heading: string;
    profile: ShareablePaymentDetails;
}

function cleanLabel(value: string): string {
    return value.trim();
}

function fieldLines(fields: readonly { label: string; value: string }[]): string[] {
    return fields.flatMap((field) => {
        const label = cleanLabel(field.label);
        const value = cleanLabel(field.value);
        return label === "" || value === "" ? [] : [`${label}: ${value}`];
    });
}

/** The default share: the figure and how it was quoted, with no payment details attached. */
export function amountOnlyShareText(amountLine: string, conversionLine: string): string {
    return [amountLine.trim(), conversionLine.trim()].filter((line) => line !== "").join("\n");
}

export function paymentFields(profile: ShareablePaymentDetails) {
    if (profile.method !== PAGO_MOVIL) {
        return profile.fields;
    }
    const [bank, document, phone, ...extras] = profile.fields;
    if (!bank || !document || !phone) {
        return null;
    }
    const details = pagoMovilDetails(bank.value, document.value, phone.value);
    return details
        ? [
              { ...bank, value: details.bank },
              { ...document, value: details.document },
              { ...phone, value: details.phone },
              ...extras,
          ]
        : null;
}

export function paymentRequestShareText({
    amountLine,
    conversionLine,
    heading,
    mode,
    profile,
}: PaymentShareInput): string | null {
    const payment = paymentFields(profile);
    if (payment === null) {
        return null;
    }
    if (profile.method === PAGO_MOVIL) {
        // Keep the exchange rate and second amount out of the bank's paste reader.
        return [
            ...payment.slice(0, 3).map((field) => field.value),
            amountLine.trim(),
            ...fieldLines(payment.slice(3)),
        ].join("\n");
    }
    if (mode === "details") {
        return payment
            .map((field) => field.value.trim())
            .filter(Boolean)
            .join("\n");
    }
    const lines = [heading.trim(), amountLine.trim(), conversionLine.trim()].filter((line) => line !== "");
    // The profile's own name is a label for this device only, so it never reaches the recipient.
    const method = profile.method.trim();
    const fields = fieldLines(payment);
    if (method !== "" || fields.length > 0) {
        lines.push("");
    }
    if (method !== "") {
        lines.push(method);
    }
    lines.push(...fields);
    return lines.join("\n");
}
