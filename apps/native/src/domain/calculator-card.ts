import type { ShareablePaymentDetails } from "./calculator-share";

interface CalculatorCardInput {
    amountLine: string;
    conversionLine: string;
    heading: string;
    profile: ShareablePaymentDetails | null;
    rateLine: string;
}

export function calculatorCardLayout(input: CalculatorCardInput) {
    const texts = [
        { text: input.heading, size: 14, bold: true, gap: 0 },
        { text: input.amountLine, size: 32, bold: true, gap: 8 },
        { text: input.conversionLine, size: 16, bold: false, gap: 8 },
        { text: input.rateLine, size: 13, bold: false, gap: 4 },
    ];
    if (input.profile) {
        texts.push({ text: input.profile.method, size: 18, bold: true, gap: 24 });
        for (const { label, value } of input.profile.fields) {
            texts.push({ text: label, size: 13, bold: false, gap: 12 }, { text: value, size: 16, bold: true, gap: 2 });
        }
    }
    return { texts };
}
