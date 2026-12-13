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

export function shareAmounts(pair: SharePair, method?: string) {
    return method === PAGO_MOVIL && pair.top.code === "VES"
        ? { payment: pair.top, equivalent: pair.bottom }
        : { payment: pair.bottom, equivalent: pair.top };
}

export interface ShareablePaymentDetails {
    fields: readonly { label: string; value: string }[];
    method: string;
    /** Never read: kept in the type so a caller can pass the stored profile straight through. */
    name?: string;
}

export interface PaymentShareInput {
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
