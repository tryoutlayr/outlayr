import { t } from "intlayer";

export interface LocaleOverrides {
    it: string;
    nl: string;
    ja: string;
    ko: string;
    "es-ES"?: string;
    "pt-PT"?: string;
}
interface TextContent extends LocaleOverrides {
    en: string;
    de: string;
    es: string;
    fr: string;
    pt: string;
}

export const text = (en: string, de: string, es: string, fr: string, pt: string, overrides: LocaleOverrides) => {
    const { it, nl, ja, ko } = overrides;
    const content: TextContent = { en, de, es, fr, pt, it, nl, ja, ko };
    if (overrides["es-ES"] !== undefined) {
        content["es-ES"] = overrides["es-ES"];
    }
    if (overrides["pt-PT"] !== undefined) {
        content["pt-PT"] = overrides["pt-PT"];
    }
    return t(content);
};
