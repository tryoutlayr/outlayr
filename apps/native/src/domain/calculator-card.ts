import type { ShareablePaymentDetails } from "./calculator-share";
import type { CardWeight, CardTone, DayCardLayout } from "./day-card";

const WIDTH = 360;
const PADDING = 24;
const CONTENT_WIDTH = WIDTH - PADDING * 2;

export interface CalculatorCardInput {
    amountLine: string;
    conversionLine: string;
    heading: string;
    profile: ShareablePaymentDetails | null;
    rateLine: string;
}

export function calculatorCardLayout(input: CalculatorCardInput): DayCardLayout {
    const texts: DayCardLayout["texts"] = [];
    let y = PADDING;
    const line = (text: string, size: number, weight: CardWeight, tone: CardTone) => {
        y += size + 5;
        texts.push({ align: "left", maxWidth: CONTENT_WIDTH, size, text, tone, weight, x: PADDING, y });
    };
    // A shortened link or account number can send a payment to the wrong recipient.
    const detail = (value: string, weight: CardWeight, tone: CardTone) => {
        const characters = [...value.trim()];
        for (let start = 0; start < characters.length; start += 36) {
            line(characters.slice(start, start + 36).join(""), 14, weight, tone);
        }
    };

    line(input.heading.toUpperCase(), 11, "mono", "muted");
    y += 8;
    line(input.amountLine, 34, "semibold", "ink");
    y += 6;
    line(input.conversionLine, 15, "regular", "ink");
    line(input.rateLine, 12, "regular", "muted");
    const rules: DayCardLayout["rules"] = [];
    if (input.profile) {
        y += 18;
        rules.push({ height: 1, width: CONTENT_WIDTH, x: PADDING, y });
        y += 8;
        detail(input.profile.method, "semibold", "ink");
        for (const { label, value } of input.profile.fields) {
            y += 9;
            detail(label, "regular", "muted");
            detail(value, "medium", "ink");
        }
    }
    return { height: y + PADDING + 5, rules, texts, width: WIDTH };
}
