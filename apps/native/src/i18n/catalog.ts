import { getIntlayer } from "intlayer";
import { intlayerPolyfill } from "react-native-intlayer";

import type { Language } from "./languages";
import { platformCopy } from "./platform-copy";
import type { Catalog } from "./translate";

/**
 * Type-only: Intlayer blocklists `*.content.*` in Metro (`react-native-intlayer/metro`), so a value import resolves
 * under tsx and tsc and then fails to bundle.
 */
type Accounts = typeof import("@/content/accounts.content").default;
type AiConsent = typeof import("@/content/ai-consent.content").default;
type Alerts = typeof import("@/content/alerts.content").default;
type Auth = typeof import("@/content/auth.content").default;
type Budgets = typeof import("@/content/budgets.content").default;
type Calculator = typeof import("@/content/calculator.content").default;
type Categories = typeof import("@/content/categories.content").default;
type Common = typeof import("@/content/common.content").default;
type Debts = typeof import("@/content/debts.content").default;
type Domain = typeof import("@/content/domain.content").default;
type Goals = typeof import("@/content/goals.content").default;
type IconNames = typeof import("@/content/icon-names.content").default;
type ImportSheet = typeof import("@/content/import.content").default;
type Insights = typeof import("@/content/insights.content").default;
type Installments = typeof import("@/content/installments.content").default;
type Log = typeof import("@/content/log.content").default;
type LogTips = typeof import("@/content/log-tips.content").default;
type Loans = typeof import("@/content/loans.content").default;
type AppImport = typeof import("@/content/app-import.content").default;
type Onboarding = typeof import("@/content/onboarding.content").default;
type OriChat = typeof import("@/content/ori-chat.content").default;
type OriChats = typeof import("@/content/ori-chats.content").default;
type OriGuides = typeof import("@/content/ori-guides.content").default;
type OriToday = typeof import("@/content/ori-today.content").default;
type Payday = typeof import("@/content/payday.content").default;
type PaywallReceipt = typeof import("@/content/paywall-receipt.content").default;
type PolicyNotice = typeof import("@/content/policy-notice.content").default;
type Pro = typeof import("@/content/pro.content").default;
type ProTutorial = typeof import("@/content/pro-tutorial.content").default;
type ProductNews = typeof import("@/content/product-news.content").default;
type Profiles = typeof import("@/content/profiles.content").default;
type Receipt = typeof import("@/content/receipt.content").default;
type Research = typeof import("@/content/research.content").default;
type Runway = typeof import("@/content/runway.content").default;
type Referrals = typeof import("@/content/referrals.content").default;
type Search = typeof import("@/content/search.content").default;
type Settings = typeof import("@/content/settings.content").default;
type SettingsAccount = typeof import("@/content/settings-account.content").default;
type SettingsAccountPanel = typeof import("@/content/settings-account-panel.content").default;
type SettingsControls = typeof import("@/content/settings-controls.content").default;
type SettingsData = typeof import("@/content/settings-data.content").default;
type SettingsFeatureLab = typeof import("@/content/settings-feature-lab.content").default;
type SettingsHome = typeof import("@/content/settings-home.content").default;
type SettingsIntegrations = typeof import("@/content/settings-integrations.content").default;
type SettingsMercadoPago = typeof import("@/content/settings-mercado-pago.content").default;
type SettingsNotifications = typeof import("@/content/settings-notifications.content").default;
type SettingsPrivacy = typeof import("@/content/settings-privacy.content").default;
type SettingsBankEmails = typeof import("@/content/settings-bank-emails.content").default;
type SettingsBanks = typeof import("@/content/settings-banks.content").default;
type SettingsWallet = typeof import("@/content/settings-wallet.content").default;
type SettingsWebhooks = typeof import("@/content/settings-webhooks.content").default;
type Sharing = typeof import("@/content/sharing.content").default;
type Streak = typeof import("@/content/streak.content").default;
type Subscriptions = typeof import("@/content/subscriptions.content").default;
type Tour = typeof import("@/content/tour.content").default;
type Transaction = typeof import("@/content/transaction.content").default;
type Transfers = typeof import("@/content/transfers.content").default;
type Update = typeof import("@/content/update.content").default;
type Voice = typeof import("@/content/voice.content").default;
type Watch = typeof import("@/content/watch.content").default;

/** The flat map and the parity guard enumerate this, so a new `.content.ts` file must be added here. */
export const DICTIONARY_KEYS = [
    "accounts",
    "ai-consent",
    "alerts",
    "auth",
    "budgets",
    "calculator",
    "categories",
    "common",
    "debts",
    "domain",
    "goals",
    "iconNames",
    "import",
    "insights",
    "installments",
    "log",
    "log-tips",
    "loans",
    "app-import",
    "onboarding",
    "ori-chat",
    "ori-chats",
    "ori-guides",
    "ori-today",
    "payday",
    "paywall-receipt",
    "policy-notice",
    "pro",
    "pro-tutorial",
    "product-news",
    "profiles",
    "receipt",
    "research",
    "runway",
    "referrals",
    "search",
    "settings",
    "settings-account",
    "settings-account-panel",
    "settings-privacy",
    "settings-bank-emails",
    "settings-banks",
    "settings-controls",
    "settings-data",
    "settings-feature-lab",
    "settings-home",
    "settings-integrations",
    "settings-mercado-pago",
    "settings-notifications",
    "settings-wallet",
    "settings-webhooks",
    "sharing",
    "streak",
    "subscriptions",
    "tour",
    "transaction",
    "transfers",
    "update",
    "voice",
    "watch",
] as const;

type Content =
    | Accounts["content"]
    | AiConsent["content"]
    | Alerts["content"]
    | Auth["content"]
    | Budgets["content"]
    | Calculator["content"]
    | Categories["content"]
    | Common["content"]
    | Debts["content"]
    | Domain["content"]
    | Goals["content"]
    | IconNames["content"]
    | ImportSheet["content"]
    | Insights["content"]
    | Installments["content"]
    | Log["content"]
    | LogTips["content"]
    | Loans["content"]
    | AppImport["content"]
    | Onboarding["content"]
    | OriChat["content"]
    | OriChats["content"]
    | OriGuides["content"]
    | OriToday["content"]
    | Payday["content"]
    | PaywallReceipt["content"]
    | PolicyNotice["content"]
    | Pro["content"]
    | ProTutorial["content"]
    | ProductNews["content"]
    | Profiles["content"]
    | Receipt["content"]
    | Research["content"]
    | Runway["content"]
    | Referrals["content"]
    | Search["content"]
    | Settings["content"]
    | SettingsAccount["content"]
    | SettingsAccountPanel["content"]
    | SettingsControls["content"]
    | SettingsData["content"]
    | SettingsFeatureLab["content"]
    | SettingsHome["content"]
    | SettingsIntegrations["content"]
    | SettingsMercadoPago["content"]
    | SettingsNotifications["content"]
    | SettingsPrivacy["content"]
    | SettingsBankEmails["content"]
    | SettingsBanks["content"]
    | SettingsWallet["content"]
    | SettingsWebhooks["content"]
    | Sharing["content"]
    | Streak["content"]
    | Subscriptions["content"]
    | Tour["content"]
    | Transaction["content"]
    | Transfers["content"]
    | Update["content"]
    | Voice["content"]
    | Watch["content"];

export type TranslationKey = keyof UnionToIntersection<Content>;

type UnionToIntersection<U> = (U extends unknown ? (k: U) => void : never) extends (k: infer I) => void ? I : never;

type PluralStem<K extends string> = K extends `${infer Stem}_other` ? Stem : never;

/** A plural is called by its stem (`t("budgets.days", { count })`), which is not a key of its own. */
export type TranslatableKey = TranslationKey | PluralStem<TranslationKey & string>;

/**
 * `@intlayer/core` reads `document.cookie` and `localStorage`, which React Native lacks. The polyfill only stubs
 * them when called, and `@/i18n` loads this module before `./context`, so the provider's call is too late.
 */
intlayerPolyfill();

function catalogFor(locale: Language): Catalog {
    const flat: Record<string, string> = {};
    for (const key of DICTIONARY_KEYS) {
        Object.assign(flat, getIntlayer(key, locale));
    }
    return platformCopy(flat);
}

export const EN = catalogFor("en");

let german: Catalog | undefined;
let spanish: Catalog | undefined;
let spainSpanish: Catalog | undefined;
let french: Catalog | undefined;
let portuguese: Catalog | undefined;
let portugalPortuguese: Catalog | undefined;

export const CATALOGS = {
    en: EN,
    get de() {
        german ??= catalogFor("de");
        return german;
    },
    get es() {
        spanish ??= catalogFor("es");
        return spanish;
    },
    get "es-ES"() {
        spainSpanish ??= catalogFor("es-ES");
        return spainSpanish;
    },
    get fr() {
        french ??= catalogFor("fr");
        return french;
    },
    get pt() {
        portuguese ??= catalogFor("pt");
        return portuguese;
    },
    get "pt-PT"() {
        portugalPortuguese ??= catalogFor("pt-PT");
        return portugalPortuguese;
    },
} satisfies Record<Language, Catalog>;
