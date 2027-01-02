import { currencyDisplayFor, isPickableCurrency } from "@outlayr/money/currency";
import { CURRENCY_NAMES } from "@outlayr/money/currency-names";

import type { Language } from "./languages";

/** From a table, since Hermes has no `Intl.DisplayNames` on iOS. */
export function currencyName(code: string, language: Language): string {
    if (language === "en" || !isPickableCurrency(code)) {
        return currencyDisplayFor(code).name;
    }
    return CURRENCY_NAMES[language === "es-ES" ? "es" : language][code];
}
