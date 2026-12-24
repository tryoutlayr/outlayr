import { useSetting } from "@/contexts/display-settings-context";
import { formatAmount, maskedAmount } from "@/domain/money";
import { useLanguage, useTranslation } from "@/i18n/context";

/** Ori opens over the Log, so it follows the Log's hidden-amounts switch itself. */
export function useOriMoney() {
    const hidden = useSetting("hideAmounts");
    const { language } = useLanguage();
    const t = useTranslation();
    const signed = (amount: number, code: string) =>
        `${amount < 0 ? "-" : ""}${formatAmount(amount, code, true, language)}`;
    return {
        shown: (amount: number, code: string) => (hidden ? maskedAmount(code) : signed(amount, code)),
        spoken: (amount: number, code: string) => (hidden ? t("voice.answer.hidden") : signed(amount, code)),
    };
}
