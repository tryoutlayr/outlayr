import { SITE_URL } from "@outlayr/shared/urls";

import type { Language } from "@/i18n/languages";

const SITE_LANGUAGE = {
    en: "en",
    de: "de",
    es: "es",
    "es-ES": "es",
    fr: "fr",
    pt: "pt",
    "pt-PT": "pt",
} as const satisfies Record<Language, string>;

// Heading ids on the privacy page, which is edited in EmDash. Renaming a heading there breaks these links.
export const PRIVACY_SECTIONS = {
    ai: {
        en: "suggestions-voice-and-receipts",
        de: "vorschläge-sprache-und-belege",
        es: "sugerencias-voz-y-recibos",
        fr: "suggestions-voix-et-tickets",
        pt: "sugestões-voz-e-recibos",
    },
    smartFill: {
        en: "merchant-suggestions-smart-fill",
        de: "händlervorschläge-intelligentes-ausfüllen",
        es: "sugerencias-de-comercios-autocompletado",
        fr: "suggestions-de-commerçants-remplissage-intelligent",
        pt: "sugestões-de-estabelecimentos-preenchimento-inteligente",
    },
} as const satisfies Record<string, Record<(typeof SITE_LANGUAGE)[Language], string>>;

export function legalUrl(
    page: "privacy" | "terms",
    language: Language,
    section?: keyof typeof PRIVACY_SECTIONS
): string {
    const siteLanguage = SITE_LANGUAGE[language];
    const path = siteLanguage === "en" ? `${SITE_URL}/${page}` : `${SITE_URL}/${siteLanguage}/${page}`;
    return section ? `${path}#${PRIVACY_SECTIONS[section][siteLanguage]}` : path;
}
