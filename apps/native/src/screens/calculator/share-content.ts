import type { CalculatorProfile } from "@/data/calculator-profiles";
import {
    amountOnlyShareText,
    paymentCurrency,
    paymentRequestShareText,
    shareAmountIssue,
    shareAmounts,
} from "@/domain/calculator-share";
import { useTranslation } from "@/i18n/context";

import { conversionLine as formatConversion, plainAmountText } from "./format";
import { useCalculatorSession, useSelectedProfile } from "./session-store";

export interface ShareContent {
    amountLine: string;
    conversionLine: string;
    heading: string;
    selected: CalculatorProfile | null;
    text: string | null;
    unavailable: string | null;
}

export function useShareContent(): ShareContent {
    const t = useTranslation();
    const session = useCalculatorSession();
    const selected = useSelectedProfile();
    const amounts = shareAmounts(session.pair, selected);
    const currency = paymentCurrency(selected) ?? session.pair.bottom.code;
    const detailsOnly = session.mode === "details" && selected !== null;
    const issue = detailsOnly
        ? null
        : shareAmountIssue(amounts, session.quote !== null, selected !== null || session.intent === "request");
    const unavailable = issue === null ? null : t(`calculator.request.${issue}`, { code: currency });
    const amountLine = !amounts || detailsOnly ? "" : plainAmountText(amounts.payment.amount, amounts.payment.code);
    const conversionLine =
        !amounts || !session.quote || detailsOnly
            ? ""
            : formatConversion(t, { ...amounts.equivalent, rate: session.quote });
    const heading = selected === null ? t("calculator.share.amountTitle") : t("calculator.request.title");
    let text: string | null = null;
    if (unavailable === null) {
        text =
            selected === null
                ? amountOnlyShareText(amountLine, conversionLine)
                : paymentRequestShareText({
                      amountLine,
                      conversionLine,
                      heading,
                      mode: session.mode,
                      profile: selected,
                  });
    }
    return { amountLine, conversionLine, heading, selected, text, unavailable };
}
