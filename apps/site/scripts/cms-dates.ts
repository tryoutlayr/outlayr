import type { SiteLocale } from "@outlayr/shared/i18n";

import { hasKey } from "../src/lib/has-key";

export const RIVALS_CHECKED = new Date(Date.UTC(2026, 9, 7));

const RIVALS_RECHECKED = {
    copilot: new Date(Date.UTC(2026, 9, 23)),
    everydollar: new Date(Date.UTC(2026, 9, 23)),
    fintonic: new Date(Date.UTC(2026, 10, 7)),
    goodbudget: new Date(Date.UTC(2026, 9, 23)),
    monefy: new Date(Date.UTC(2026, 9, 23)),
    "money-lover": new Date(Date.UTC(2026, 9, 26)),
    spendee: new Date(Date.UTC(2026, 9, 23)),
    ynab: new Date(Date.UTC(2026, 9, 23)),
};

export function rivalChecked(slug: string): Date {
    return hasKey(RIVALS_RECHECKED, slug) ? RIVALS_RECHECKED[slug] : RIVALS_CHECKED;
}

// A refresh that rewrote only some languages of a page; its other languages keep the shared date.
const REVISED = new Map<string, Partial<Record<SiteLocale, Date>>>([
    ["/compare/fintonic", { es: new Date(Date.UTC(2026, 11, 3)) }],
    ["/guides/best-expense-tracker-apps", { en: new Date(Date.UTC(2026, 11, 7)), es: new Date(Date.UTC(2026, 11, 7)) }],
    [
        "/guides/best-expense-tracker-apps-brazil",
        { en: new Date(Date.UTC(2026, 11, 7)), es: new Date(Date.UTC(2026, 11, 7)) },
    ],
    [
        "/guides/best-multi-currency-budget-apps",
        { en: new Date(Date.UTC(2026, 11, 7)), es: new Date(Date.UTC(2026, 11, 7)) },
    ],
    ["/guides/best-open-source-expense-tracker-apps", { es: new Date(Date.UTC(2026, 11, 7)) }],
    [
        "/guides/best-subscription-tracker-apps",
        { en: new Date(Date.UTC(2026, 11, 7)), es: new Date(Date.UTC(2026, 11, 7)) },
    ],
    ["/guides/ynab-alternatives", { en: new Date(Date.UTC(2026, 11, 7)), es: new Date(Date.UTC(2026, 11, 7)) }],
    ["/guides/expense-tracker-template", { es: new Date(Date.UTC(2026, 11, 3)) }],
    ["/guides/how-to-pay-cashea", { es: new Date(Date.UTC(2026, 11, 9)) }],
    ["/guides/subscription-tracker", { es: new Date(Date.UTC(2026, 11, 9)) }],
]);

export function revised(path: string, locale: SiteLocale, shared: Date): Date {
    return REVISED.get(path)?.[locale] ?? shared;
}

export const EXPORTS_CHECKED = new Date(Date.UTC(2026, 9, 23));

export function compareUpdated(slug: string): Date {
    const checked = rivalChecked(slug);
    return checked > EXPORTS_CHECKED ? checked : EXPORTS_CHECKED;
}

export const LISTS_CHECKED = new Date(Date.UTC(2026, 9, 9));

const LISTS_RECHECKED = {
    "best-budget-apps": new Date(Date.UTC(2026, 9, 23)),
    "best-budget-apps-canada": new Date(Date.UTC(2026, 10, 7)),
    "best-budget-apps-france": new Date(Date.UTC(2026, 10, 7)),
    "best-expense-tracker-apps": new Date(Date.UTC(2026, 10, 7)),
    "best-expense-tracker-apps-brazil": new Date(Date.UTC(2026, 10, 7)),
    "best-expense-tracker-apps-latin-america": new Date(Date.UTC(2026, 11, 8)),
    "best-open-source-expense-tracker-apps": new Date(Date.UTC(2026, 10, 7)),
    "50-30-20-rule": new Date(Date.UTC(2026, 10, 17)),
    "best-multi-currency-budget-apps": new Date(Date.UTC(2026, 10, 17)),
    "best-subscription-tracker-apps": new Date(Date.UTC(2026, 10, 17)),
    "cancel-app-store-subscription": new Date(Date.UTC(2026, 10, 17)),
    "cancel-chatgpt-subscription": new Date(Date.UTC(2026, 10, 17)),
    "cancel-google-play-subscription": new Date(Date.UTC(2026, 10, 17)),
    "how-to-cancel-a-subscription": new Date(Date.UTC(2026, 10, 17)),
    "budget-app-without-bank-account": new Date(Date.UTC(2026, 10, 16)),
    "budget-app-for-couples": new Date(Date.UTC(2026, 10, 24)),
    "budget-categories": new Date(Date.UTC(2026, 10, 17)),
    "how-much-do-budget-apps-cost": new Date(Date.UTC(2026, 10, 17)),
    "how-to-pay-cashea": new Date(Date.UTC(2026, 10, 7)),
    "mint-alternative": new Date(Date.UTC(2026, 9, 23)),
    "multi-currency-expense-tracker": new Date(Date.UTC(2026, 10, 11)),
    "track-money-sent-home": new Date(Date.UTC(2026, 10, 3)),
    "what-is-rocket-money": new Date(Date.UTC(2026, 10, 17)),
    "ynab-alternatives": new Date(Date.UTC(2026, 9, 23)),
};

export function listChecked(slug: string): Date {
    return hasKey(LISTS_RECHECKED, slug) ? LISTS_RECHECKED[slug] : LISTS_CHECKED;
}

export const GUIDES_UPDATED = new Date(Date.UTC(2026, 9, 23));

export function guideUpdated(slug: string): Date {
    const checked = listChecked(slug);
    return checked > GUIDES_UPDATED ? checked : GUIDES_UPDATED;
}

export const GUIDES_PUBLISHED = {
    "50-30-20-rule": new Date(Date.UTC(2026, 10, 17)),
    "ai-expense-tracker": new Date(Date.UTC(2026, 9, 23)),
    "apple-pay-expense-tracker": new Date(Date.UTC(2026, 9, 3)),
    "best-budget-apps": new Date(Date.UTC(2026, 9, 23)),
    "best-budget-apps-canada": new Date(Date.UTC(2026, 10, 7)),
    "best-budget-apps-france": new Date(Date.UTC(2026, 10, 7)),
    "best-expense-tracker-apps": new Date(Date.UTC(2026, 9, 9)),
    "best-expense-tracker-apps-brazil": new Date(Date.UTC(2026, 10, 7)),
    "best-expense-tracker-apps-latin-america": new Date(Date.UTC(2026, 10, 3)),
    "best-multi-currency-budget-apps": new Date(Date.UTC(2026, 10, 17)),
    "best-open-source-expense-tracker-apps": new Date(Date.UTC(2026, 9, 20)),
    "best-subscription-tracker-apps": new Date(Date.UTC(2026, 9, 9)),
    "budget-app-without-bank-account": new Date(Date.UTC(2026, 10, 16)),
    "budget-app-for-couples": new Date(Date.UTC(2026, 10, 24)),
    "budget-categories": new Date(Date.UTC(2026, 10, 17)),
    "budget-planner": new Date(Date.UTC(2026, 9, 7)),
    "cancel-app-store-subscription": new Date(Date.UTC(2026, 10, 17)),
    "cancel-chatgpt-subscription": new Date(Date.UTC(2026, 10, 17)),
    "cancel-google-play-subscription": new Date(Date.UTC(2026, 10, 17)),
    "expense-tracker-template": new Date(Date.UTC(2026, 9, 9)),
    "how-much-do-budget-apps-cost": new Date(Date.UTC(2026, 10, 17)),
    "how-to-cancel-a-subscription": new Date(Date.UTC(2026, 10, 17)),
    "how-to-pay-cashea": new Date(Date.UTC(2026, 10, 7)),
    "how-to-track-expenses": new Date(Date.UTC(2026, 9, 23)),
    "mint-alternative": new Date(Date.UTC(2026, 9, 7)),
    "multi-currency-expense-tracker": new Date(Date.UTC(2026, 9, 3)),
    "receipt-scanner": new Date(Date.UTC(2026, 9, 3)),
    "subscription-tracker": new Date(Date.UTC(2026, 9, 7)),
    "track-money-sent-home": new Date(Date.UTC(2026, 10, 3)),
    "voice-expense-tracker": new Date(Date.UTC(2026, 9, 9)),
    "what-is-rocket-money": new Date(Date.UTC(2026, 10, 17)),
    "ynab-alternatives": new Date(Date.UTC(2026, 9, 23)),
};

export const COUNTRIES_UPDATED = new Date(Date.UTC(2026, 11, 7));

export const HELP_PUBLISHED = new Date(Date.UTC(2026, 10, 17));
export const HELP_UPDATED = new Date(Date.UTC(2026, 10, 17));

// Daniel sets this day himself; a policy edit or a new notice never moves it.
export const POLICY_EFFECTIVE_DAY = new Date(Date.UTC(2026, 11, 14));

export const LEGAL_DAYS = {
    "delete-account": new Date(Date.UTC(2026, 11, 11)),
    privacy: POLICY_EFFECTIVE_DAY,
    terms: POLICY_EFFECTIVE_DAY,
} as const;
