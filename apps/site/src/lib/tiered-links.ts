import { pathWithoutLocale } from "@outlayr/shared/i18n";
import type { SiteLocale } from "@outlayr/shared/i18n";
import { SITE_URL } from "@outlayr/shared/urls";

import { hubs } from "./cms-paths";
import type { PageRef } from "./site";

/** 1 sells Outlayr, 2 compares it or explains a feature, 3 informs. Body and related links only go level or up. */
type Tier = 1 | 2 | 3;

const HUBS: ReadonlySet<string> = new Set([...Object.values(hubs), "/tools"]);

const INFORMATIONAL_GUIDES: ReadonlySet<string> = new Set([
    "50-30-20-rule",
    "budget-categories",
    "cancel-app-store-subscription",
    "cancel-chatgpt-subscription",
    "cancel-google-play-subscription",
    "cancel-spotify-subscription",
    "expense-tracker-template",
    "how-to-cancel-a-subscription",
    "how-to-pay-cashea",
    "how-to-track-expenses",
    "meses-sin-intereses",
    "rocket-money-cost",
    "subscription-finder",
    "track-money-sent-home",
    "what-is-rocket-money",
]);

/** The tier of a path without its locale, or undefined for pages outside the strategy, such as the legal ones. */
export function tierOf(path: string): Tier | undefined {
    const [, section = "", slug] = path.split("/");
    switch (section) {
        case "":
        case "pricing": {
            return 1;
        }
        case "compare":
        case "countries": {
            return 2;
        }
        case "guides": {
            return slug !== undefined && INFORMATIONAL_GUIDES.has(slug) ? 3 : 2;
        }
        case "blog":
        case "help":
        case "tools": {
            return slug === undefined ? 2 : 3;
        }
        case "faq":
        case "support": {
            return 3;
        }
        default: {
            return undefined;
        }
    }
}

/** The path an href on this site points at, with no locale, query or hash; undefined when it leaves the site. */
export function internalPath(href: string): string | undefined {
    const url = URL.parse(href, SITE_URL);
    return url?.origin === SITE_URL ? pathWithoutLocale(url.pathname) : undefined;
}

/** Whether a body or related link takes readers from a page that sells to one that informs. Hubs list everything. */
export function leadsDown(from: string, href: string): boolean {
    const source = internalPath(from);
    const target = internalPath(href);
    if (source === undefined || target === undefined || HUBS.has(source)) {
        return false;
    }
    return (tierOf(source) ?? 3) < 3 && tierOf(target) === 3;
}

const LINKED = /"href":"([^"]+)"|\]\((\/[^)\s]*)\)/gu;

/** Every page of this site the text of a JSON entry links to, by Portable Text mark or `[label](/path)`. */
export function pagesLinkedIn(json: string): Set<string> {
    const hrefs = [...json.matchAll(LINKED)].map(([, mark, inline]) => mark ?? inline ?? "");
    return new Set(hrefs.flatMap((href) => internalPath(href) ?? []));
}

// Italian, Dutch, Japanese and Korean have no pages in the strategy yet.
type ByLocale<T> = Partial<Record<SiteLocale, T>>;

export type TieredLink = readonly [to: PageRef, anchor: string];

/** What opens the sentence with the links on the topic, and the one with the links to Outlayr itself. */
export const LEADS: ByLocale<Readonly<Record<"product" | "topic", string>>> = {
    en: { product: "Get started:", topic: "See also:" },
    es: { product: "Para empezar:", topic: "Mira también:" },
    pt: { product: "Para começar:", topic: "Veja também:" },
    fr: { product: "Pour commencer :", topic: "À voir aussi :" },
    de: { product: "Zum Einstieg:", topic: "Siehe auch:" },
};

export const LINKS: ByLocale<Readonly<Record<string, readonly TieredLink[]>>> = {
    en: {
        "/compare/copilot": [
            ["/guides/apple-pay-expense-tracker", "logging Apple Pay purchases as you pay"],
            ["/pricing", "Outlayr plans and pricing"],
        ],
        "/compare/everydollar": [
            ["/guides/ynab-alternatives", "YNAB alternatives, by what you need"],
            ["/pricing", "what Outlayr costs"],
        ],
        "/compare/fintonic": [["/pricing", "Outlayr free and Pro plans"]],
        "/compare/goodbudget": [
            ["/guides/budget-app-for-couples", "how to budget as a couple"],
            ["/compare/ynab", "Outlayr vs YNAB"],
            ["/pricing", "Outlayr plans and pricing"],
        ],
        "/compare/monarch": [
            ["/pricing", "what Outlayr costs"],
            ["/", "Outlayr expense and budget app"],
        ],
        "/compare/monefy": [
            ["/guides/best-expense-tracker-apps", "the best expense tracker apps"],
            ["/pricing", "Outlayr free and Pro plans"],
        ],
        "/compare/money-lover": [
            ["/compare/spendee", "Outlayr as a Spendee alternative"],
            ["/pricing", "Outlayr plans and pricing"],
        ],
        "/compare/pocketguard": [
            ["/guides/budget-planner", "planning a budget with a spending pace"],
            ["/pricing", "what Outlayr costs"],
        ],
        "/compare/rocket-money": [["/pricing", "Outlayr free and Pro plans"]],
        "/compare/spendee": [
            ["/compare/wallet", "Outlayr as an alternative to Wallet by BudgetBakers"],
            ["/pricing", "Outlayr plans and pricing"],
        ],
        "/compare/wallet": [
            ["/guides/multi-currency-expense-tracker", "tracking expenses in any currency"],
            ["/compare/spendee", "Outlayr vs Spendee"],
            ["/pricing", "what Outlayr costs"],
        ],
        "/compare/ynab": [
            ["/pricing", "Outlayr free and Pro plans"],
            ["/", "Outlayr open source budget app"],
        ],
        "/countries/argentina": [
            ["/", "Outlayr expense tracker"],
            ["/pricing", "Outlayr plans and pricing"],
        ],
        "/countries/colombia": [
            ["/countries/mexico", "tracking expenses in Mexico"],
            ["/", "Outlayr budget and expense app"],
        ],
        "/countries/mexico": [["/countries/colombia", "tracking expenses in Colombia, from Nequi to Addi"]],
        "/countries/venezuela": [
            ["/", "open source expense tracker"],
            ["/pricing", "what Outlayr costs"],
        ],
        "/guides/50-30-20-rule": [["/guides/best-budget-apps", "best budgeting apps"]],
        "/guides/ai-expense-tracker": [["/", "Outlayr expense tracker"]],
        "/guides/apple-pay-expense-tracker": [
            ["/guides/ai-expense-tracker", "logging an expense in one sentence"],
            ["/", "Outlayr budget and expense app"],
        ],
        "/guides/best-budget-apps": [["/", "Outlayr budget app"]],
        "/guides/best-budget-apps-canada": [["/", "Outlayr budgeting app"]],
        "/guides/best-budget-apps-france": [
            ["/guides/best-budget-apps", "the best budget apps, by how you budget"],
            ["/", "open source expense tracker"],
        ],
        "/guides/best-budgeting-apps-australia": [
            ["/guides/best-budget-apps", "the best budget apps"],
            ["/guides/best-budgeting-apps-uk", "the best budgeting apps in the UK"],
            ["/", "Outlayr expense tracker and budget app"],
        ],
        "/guides/best-budgeting-apps-uk": [
            ["/guides/best-budget-apps", "budget apps compared"],
            ["/guides/best-budgeting-apps-australia", "the best budgeting apps in Australia"],
            ["/", "Outlayr budget app"],
        ],
        "/guides/best-expense-tracker-apps": [
            ["/guides/ai-expense-tracker", "AI expense tracker"],
            ["/", "Outlayr expense tracker"],
        ],
        "/guides/best-expense-tracker-apps-brazil": [
            ["/guides/best-expense-tracker-apps-latin-america", "the best expense trackers in Latin America"],
            ["/", "Outlayr expense tracker"],
        ],
        "/guides/best-expense-tracker-apps-latin-america": [
            ["/countries/mexico", "expense tracker for Mexico"],
            ["/", "Outlayr budget and expense app"],
        ],
        "/guides/best-multi-currency-budget-apps": [["/", "budget app that tracks multiple currencies"]],
        "/guides/best-open-source-expense-tracker-apps": [["/", "Outlayr, the open source expense tracker"]],
        "/guides/best-subscription-tracker-apps": [
            ["/", "Outlayr subscription and expense tracker"],
            ["/pricing", "Outlayr free and Pro plans"],
        ],
        "/guides/budget-app-for-couples": [
            ["/compare/goodbudget", "Outlayr as a Goodbudget alternative"],
            ["/", "open source expense tracker"],
        ],
        "/guides/budget-app-without-bank-account": [
            ["/guides/best-open-source-expense-tracker-apps", "the best open source expense trackers"],
            ["/", "Outlayr expense tracker"],
        ],
        "/guides/budget-categories": [["/guides/expense-tracker-template", "free expense tracker template for Excel"]],
        "/guides/budget-planner": [
            ["/compare/pocketguard", "Outlayr as a PocketGuard alternative"],
            ["/", "Outlayr budget and expense app"],
        ],
        "/guides/cancel-app-store-subscription": [
            ["/guides/cancel-google-play-subscription", "how to cancel a Google Play subscription"],
            ["/guides/best-subscription-tracker-apps", "best subscription tracker apps"],
        ],
        "/guides/cancel-chatgpt-subscription": [
            ["/guides/cancel-app-store-subscription", "how to cancel an App Store subscription"],
            ["/guides/best-subscription-tracker-apps", "subscription tracker apps"],
        ],
        "/guides/cancel-google-play-subscription": [
            ["/guides/cancel-app-store-subscription", "canceling a subscription on iPhone"],
            ["/guides/best-subscription-tracker-apps", "best subscription management apps"],
        ],
        "/guides/cancel-spotify-subscription": [
            ["/tools/subscription-cost-calculator", "subscription cost calculator"],
            ["/guides/best-subscription-tracker-apps", "best apps to track subscriptions"],
        ],
        "/guides/expense-tracker-template": [
            ["/blog/spreadsheet-vs-expense-tracker-app", "spreadsheet vs expense tracker app"],
            ["/guides/best-expense-tracker-apps", "expense tracker apps"],
        ],
        "/guides/how-much-do-budget-apps-cost": [
            ["/guides/best-budget-apps", "best budget apps"],
            ["/pricing", "Outlayr plans and pricing"],
        ],
        "/guides/how-to-cancel-a-subscription": [
            ["/guides/cancel-google-play-subscription", "canceling a subscription on Android"],
            ["/guides/best-subscription-tracker-apps", "best subscription tracking apps"],
        ],
        "/guides/how-to-pay-cashea": [
            ["/help/how-do-i-track-an-installment-purchase", "how to track an installment purchase"],
        ],
        "/guides/how-to-track-expenses": [
            ["/guides/best-expense-tracker-apps", "best expense tracker apps"],
            ["/blog/cash-expense-tracker", "how to track cash expenses"],
            ["/", "Outlayr expense tracker"],
        ],
        "/guides/income-and-expense-tracker": [
            ["/guides/best-expense-tracker-apps", "expense tracker apps compared"],
            ["/guides/best-budget-apps", "the best budget apps, by how you budget"],
            ["/compare/goodbudget", "Outlayr vs Goodbudget"],
        ],
        "/guides/mint-alternative": [
            ["/guides/best-expense-tracker-apps", "which expense tracker app to pick"],
            ["/", "Outlayr expense tracker"],
        ],
        "/guides/multi-currency-expense-tracker": [
            ["/guides/best-multi-currency-budget-apps", "the best multi-currency budget apps"],
            ["/compare/wallet", "Outlayr vs Wallet by BudgetBakers"],
            ["/", "Outlayr expense tracker for any currency"],
        ],
        "/guides/receipt-scanner": [
            ["/guides/apple-pay-expense-tracker", "Apple Pay expense tracker"],
            ["/", "open source expense tracker"],
        ],
        "/guides/subscription-tracker": [
            ["/", "open source expense and subscription tracker"],
            ["/pricing", "what Outlayr costs"],
        ],
        "/guides/track-money-sent-home": [
            ["/blog/paid-in-one-currency-spending-in-another", "paid in one currency, spending in another"],
            ["/help/can-i-track-expenses-in-several-currencies", "tracking expenses in several currencies"],
        ],
        "/guides/voice-expense-tracker": [["/", "Outlayr expense tracker"]],
        "/guides/what-is-rocket-money": [
            ["/blog/free-rocket-money-alternative", "free Rocket Money alternatives"],
            ["/blog/what-happened-to-truebill", "what happened to Truebill"],
            ["/guides/subscription-tracker", "subscription tracker app"],
        ],
        "/guides/ynab-alternatives": [
            ["/guides/best-budget-apps", "best budgeting apps"],
            ["/", "Outlayr budget and expense app"],
        ],
        "/help/can-i-track-expenses-in-several-currencies": [
            ["/blog/spending-abroad-without-losing-the-thread", "spending abroad without losing the thread"],
        ],
        "/help/does-outlayr-link-my-bank": [
            ["/blog/import-bank-statement-csv-pdf-budget-app", "importing bank statements from CSV or PDF"],
            ["/blog/bank-texts-that-log-themselves", "bank texts that log themselves"],
        ],
        "/help/how-do-i-add-an-expense-by-voice": [
            ["/blog/voice-entries-in-any-language", "voice entries in any app language"],
            ["/help/how-do-i-scan-a-receipt", "how to scan a receipt"],
        ],
        "/help/how-do-i-scan-a-receipt": [
            ["/help/how-do-i-add-an-expense-by-voice", "how to add an expense by voice"],
            ["/help/how-does-apple-pay-logging-work", "how Apple Pay logging works"],
        ],
        "/help/how-do-i-track-an-installment-purchase": [
            ["/countries/mexico", "cards and installments in Mexico"],
            ["/blog/installment-tracker-app", "installment tracker apps"],
        ],
        "/help/how-do-subscription-reminders-work": [
            ["/blog/subscription-price-increase-tracker", "tracking subscription price increases"],
        ],
        "/help/how-does-apple-pay-logging-work": [
            ["/blog/budget-widgets-iphone-android", "budget widgets for iPhone and Android"],
            ["/help/how-do-i-scan-a-receipt", "scanning a receipt with Outlayr"],
        ],
        "/tools/50-30-20-budget-calculator": [
            ["/guides/50-30-20-rule", "the 50/30/20 rule, with a worked example"],
            ["/guides/budget-categories", "budget categories: the list to start with"],
            ["/", "Outlayr budget app"],
        ],
        "/tools/dolar-bcv-hoy": [
            ["/blog/when-bs-could-mean-two-currencies", "when “Bs” could mean two currencies"],
            ["/tools/dolar-hoy-argentina", "dollar today in Argentina"],
            ["/guides/multi-currency-expense-tracker", "multi-currency expense tracker"],
        ],
        "/tools/dolar-hoy-argentina": [
            ["/tools/dolar-bcv-hoy", "BCV dollar and euro rates today"],
            ["/blog/paid-in-one-currency-spending-in-another", "earning and spending in different currencies"],
        ],
        "/tools/dolar-hoy-bolivia": [
            ["/guides/multi-currency-expense-tracker", "multi-currency expense tracker"],
            ["/blog/paid-in-one-currency-spending-in-another", "budgeting across two currencies"],
        ],
        "/tools/installment-calculator": [
            ["/countries/mexico", "tracking expenses in Mexico"],
            ["/blog/installment-tracker-app", "tracking Klarna and Affirm payments"],
            ["/guides/best-expense-tracker-apps", "best expense tracker apps"],
        ],
        "/tools/loan-calculator": [
            ["/blog/debt-payoff-tracker", "how to track paying off debt"],
            ["/guides/best-budget-apps", "best budget apps"],
        ],
        "/tools/split-expenses-calculator": [
            ["/guides/budget-app-for-couples", "budget app for couples"],
            ["/blog/splitwise-alternative", "the best Splitwise alternatives"],
            ["/blog/tricount-vs-splitwise", "Tricount vs Splitwise"],
        ],
        "/tools/subscription-cost-calculator": [
            ["/blog/what-your-subscriptions-cost-in-a-year", "what your subscriptions cost in a year"],
            ["/guides/how-to-cancel-a-subscription", "how to cancel a subscription"],
            ["/", "Outlayr expense and subscription app"],
        ],
    },
    es: {
        "/compare/copilot": [
            ["/guides/apple-pay-expense-tracker", "registrar tus compras con Apple Pay"],
            ["/pricing", "planes y precios de Outlayr"],
        ],
        "/compare/everydollar": [
            ["/guides/ynab-alternatives", "alternativas a YNAB, según lo que necesitas"],
            ["/pricing", "cuánto cuesta Outlayr"],
        ],
        "/compare/fintonic": [
            ["/pricing", "planes gratis y Pro de Outlayr"],
            ["/", "app para controlar gastos"],
        ],
        "/compare/goodbudget": [
            ["/guides/budget-app-for-couples", "cómo presupuestar en pareja"],
            ["/compare/ynab", "Outlayr vs YNAB"],
            ["/pricing", "planes y precios de Outlayr"],
        ],
        "/compare/monarch": [["/pricing", "cuánto cuesta Outlayr"]],
        "/compare/monefy": [
            ["/guides/best-expense-tracker-apps", "la mejor app para controlar gastos"],
            ["/pricing", "planes gratis y Pro de Outlayr"],
            ["/", "app para controlar gastos"],
        ],
        "/compare/money-lover": [
            ["/compare/spendee", "Outlayr como alternativa a Spendee"],
            ["/pricing", "planes y precios de Outlayr"],
        ],
        "/compare/pocketguard": [
            ["/guides/budget-planner", "cómo armar tu presupuesto"],
            ["/pricing", "cuánto cuesta Outlayr"],
        ],
        "/compare/rocket-money": [
            ["/pricing", "planes gratis y Pro de Outlayr"],
            ["/", "app para controlar suscripciones"],
        ],
        "/compare/spendee": [
            ["/compare/wallet", "Outlayr como alternativa a Wallet by BudgetBakers"],
            ["/pricing", "planes y precios de Outlayr"],
        ],
        "/compare/wallet": [
            ["/guides/multi-currency-expense-tracker", "controlar gastos en cualquier moneda"],
            ["/compare/spendee", "Outlayr vs Spendee"],
            ["/pricing", "cuánto cuesta Outlayr"],
        ],
        "/compare/ynab": [["/pricing", "planes gratis y Pro de Outlayr"]],
        "/countries/argentina": [["/", "app de control de gastos Outlayr"]],
        "/countries/colombia": [
            ["/countries/mexico", "controlar gastos en México"],
            ["/", "app de Outlayr para registrar gastos"],
        ],
        "/countries/mexico": [["/countries/colombia", "controlar gastos en Colombia, de Nequi a Addi"]],
        "/countries/venezuela": [["/", "control de gastos de código abierto"]],
        "/guides/50-30-20-rule": [["/guides/best-budget-apps", "mejores apps para hacer un presupuesto"]],
        "/guides/ai-expense-tracker": [["/", "app de control de gastos Outlayr"]],
        "/guides/app-para-controlar-gastos-argentina": [
            ["/countries/argentina", "control de gastos en pesos y dólares"],
            ["/guides/cuotas-o-contado", "cuotas o contado: cómo decidir"],
            ["/guides/best-multi-currency-budget-apps", "las mejores apps de presupuesto multimoneda"],
            ["/guides/best-expense-tracker-apps", "apps de gastos, según lo que necesitas"],
            ["/guides/budget-planner", "planificador de presupuesto"],
            ["/guides/best-expense-tracker-apps-brazil", "apps para controlar gastos en Brasil"],
        ],
        "/guides/apple-pay-expense-tracker": [
            ["/guides/ai-expense-tracker", "registrar un gasto en una frase"],
            ["/", "app de Outlayr para registrar gastos"],
        ],
        "/guides/best-budget-apps": [["/", "app de presupuesto personal"]],
        "/guides/best-budget-apps-canada": [["/", "control de gastos de código abierto"]],
        "/guides/best-budget-apps-france": [
            ["/guides/best-budget-apps", "las mejores apps de presupuesto"],
            ["/", "app de control de gastos Outlayr"],
        ],
        "/guides/best-expense-tracker-apps": [
            ["/guides/best-budget-apps", "apps de presupuesto, según cómo presupuestas"],
            ["/guides/ai-expense-tracker", "control de gastos con IA"],
            ["/", "app para controlar gastos"],
        ],
        "/guides/best-expense-tracker-apps-brazil": [
            ["/guides/best-expense-tracker-apps-latin-america", "apps para controlar gastos en Latinoamérica"],
            ["/", "app de Outlayr para registrar gastos"],
        ],
        "/guides/best-expense-tracker-apps-latin-america": [
            ["/countries/mexico", "control de tarjetas y mensualidades en México"],
            ["/", "control de gastos de código abierto"],
        ],
        "/guides/best-multi-currency-budget-apps": [["/", "app de control de gastos Outlayr"]],
        "/guides/best-open-source-expense-tracker-apps": [
            ["/compare/monefy", "Outlayr como alternativa a Monefy"],
            ["/", "app de Outlayr para registrar gastos"],
        ],
        "/guides/best-subscription-tracker-apps": [
            ["/guides/best-expense-tracker-apps", "comparativa de apps de gastos"],
            ["/", "app para controlar gastos y suscripciones"],
            ["/pricing", "planes y precios de Outlayr"],
        ],
        "/guides/budget-app-for-couples": [
            ["/guides/plata-prestada-a-un-amigo", "cómo anotar la plata que prestaste"],
            ["/", "app para controlar gastos en pareja"],
        ],
        "/guides/budget-app-without-bank-account": [
            ["/guides/best-open-source-expense-tracker-apps", "apps de gastos de código abierto"],
            ["/", "control de gastos de código abierto"],
        ],
        "/guides/budget-categories": [["/guides/expense-tracker-template", "planilla de gastos gratis para Excel"]],
        "/guides/budget-planner": [
            ["/compare/pocketguard", "Outlayr como alternativa a PocketGuard"],
            ["/", "app de control de gastos Outlayr"],
        ],
        "/guides/cancel-app-store-subscription": [
            ["/guides/cancel-google-play-subscription", "cómo cancelar suscripciones de Google Play"],
            ["/guides/best-subscription-tracker-apps", "mejores gestores de suscripciones"],
        ],
        "/guides/cancel-chatgpt-subscription": [
            ["/guides/cancel-app-store-subscription", "cómo cancelar una suscripción del App Store"],
        ],
        "/guides/cancel-google-play-subscription": [
            ["/guides/cancel-app-store-subscription", "cancelar una suscripción en el iPhone"],
            ["/guides/best-subscription-tracker-apps", "mejores apps para controlar suscripciones"],
        ],
        "/guides/cancel-spotify-subscription": [
            ["/tools/subscription-cost-calculator", "calculadora de suscripciones"],
            ["/guides/best-subscription-tracker-apps", "apps para administrar suscripciones"],
        ],
        "/guides/cuotas-o-contado": [
            ["/countries/argentina", "controlar gastos en Argentina"],
            ["/countries/mexico", "app de gastos para México"],
            ["/guides/best-expense-tracker-apps", "la mejor app para controlar gastos"],
            ["/guides/best-expense-tracker-apps-brazil", "las mejores apps de gastos en Brasil"],
            ["/guides/multi-currency-expense-tracker", "control de gastos multimoneda"],
        ],
        "/guides/expense-tracker-template": [
            ["/guides/best-expense-tracker-apps", "mejores apps para controlar gastos"],
            ["/blog/spreadsheet-vs-expense-tracker-app", "hoja de cálculo vs app de gastos"],
        ],
        "/guides/fintonic-alternatives": [["/compare/monefy", "Outlayr vs Monefy"]],
        "/guides/how-much-do-budget-apps-cost": [
            ["/guides/best-budget-apps", "comparativa de apps de presupuesto"],
            ["/pricing", "cuánto cuesta Outlayr"],
        ],
        "/guides/how-to-cancel-a-subscription": [
            ["/guides/cancel-google-play-subscription", "cancelar una suscripción en Android"],
            ["/guides/best-subscription-tracker-apps", "gestor de suscripciones"],
        ],
        "/guides/how-to-pay-cashea": [
            ["/help/how-do-i-track-an-installment-purchase", "cómo registrar una compra en cuotas"],
            ["/", "app para controlar gastos en Venezuela"],
        ],
        "/guides/how-to-track-expenses": [
            ["/guides/best-expense-tracker-apps", "apps de gastos, según lo que necesitas"],
            ["/blog/app-control-gastos-efectivo", "app para controlar gastos en efectivo"],
        ],
        "/guides/meses-sin-intereses": [
            ["/blog/app-para-controlar-cuotas", "app para controlar cuotas"],
            ["/guides/best-expense-tracker-apps", "apps para controlar gastos"],
        ],
        "/guides/mint-alternative": [
            ["/guides/best-budget-apps-canada", "las mejores apps de presupuesto en Canadá"],
            ["/", "app de Outlayr para registrar gastos"],
        ],
        "/guides/multi-currency-expense-tracker": [
            ["/guides/best-multi-currency-budget-apps", "apps de presupuesto en varias monedas"],
            ["/compare/wallet", "Outlayr vs Wallet by BudgetBakers"],
            ["/", "control de gastos de código abierto"],
        ],
        "/guides/plata-prestada-a-un-amigo": [
            ["/guides/cuotas-o-contado", "si conviene pagar en cuotas"],
            ["/compare/spendee", "Outlayr como alternativa a Spendee"],
            ["/", "app de control de gastos Outlayr"],
        ],
        "/guides/receipt-scanner": [
            ["/guides/apple-pay-expense-tracker", "control de gastos con Apple Pay"],
            ["/", "app de Outlayr para registrar gastos"],
        ],
        "/guides/subscription-tracker": [
            ["/", "control de gastos de código abierto"],
            ["/pricing", "planes gratis y Pro de Outlayr"],
        ],
        "/guides/track-money-sent-home": [
            ["/blog/paid-in-one-currency-spending-in-another", "cobrar en una moneda y gastar en otra"],
            ["/help/can-i-track-expenses-in-several-currencies", "cómo registrar gastos en varias monedas"],
        ],
        "/guides/voice-expense-tracker": [["/", "app de control de gastos Outlayr"]],
        "/guides/what-is-rocket-money": [
            ["/blog/free-rocket-money-alternative", "alternativas gratis a Rocket Money"],
            ["/blog/what-happened-to-truebill", "qué pasó con Truebill"],
        ],
        "/guides/ynab-alternatives": [["/", "app de Outlayr para registrar gastos"]],
        "/help/can-i-track-expenses-in-several-currencies": [
            ["/blog/spending-abroad-without-losing-the-thread", "gastar en el exterior sin perder la cuenta"],
        ],
        "/help/does-outlayr-link-my-bank": [
            ["/blog/importar-extracto-bancario-csv-pdf-app", "importar un extracto bancario en CSV o PDF"],
            ["/blog/bank-texts-that-log-themselves", "mensajes del banco que se registran solos"],
        ],
        "/help/how-do-i-add-an-expense-by-voice": [
            ["/blog/voice-entries-in-any-language", "entradas por voz en varios idiomas"],
            ["/help/how-do-i-scan-a-receipt", "cómo escanear un recibo"],
        ],
        "/help/how-do-i-scan-a-receipt": [
            ["/help/how-do-i-add-an-expense-by-voice", "cómo agregar un gasto por voz"],
            ["/help/how-does-apple-pay-logging-work", "cómo funciona el registro con Apple Pay"],
        ],
        "/help/how-do-i-track-an-installment-purchase": [
            ["/guides/cuotas-o-contado", "cuándo conviene comprar en cuotas"],
            ["/blog/app-para-controlar-cuotas", "cómo controlar cuotas de Cashea y Klarna"],
        ],
        "/help/how-do-subscription-reminders-work": [
            ["/blog/controlar-subidas-precio-suscripciones", "controlar subidas de precio en suscripciones"],
        ],
        "/help/how-does-apple-pay-logging-work": [
            ["/blog/widgets-presupuesto-iphone-android", "widgets de presupuesto para iPhone y Android"],
            ["/help/how-do-i-scan-a-receipt", "escanear recibos con Outlayr"],
        ],
        "/tools/50-30-20-budget-calculator": [
            ["/guides/50-30-20-rule", "la regla 50/30/20, con un ejemplo"],
            ["/guides/budget-categories", "categorías de presupuesto: la lista para empezar"],
        ],
        "/tools/dolar-bcv-hoy": [
            ["/blog/when-bs-could-mean-two-currencies", "cuando “Bs” podía ser dos monedas"],
            ["/tools/dolar-hoy-argentina", "dólar hoy en Argentina"],
            ["/guides/multi-currency-expense-tracker", "control de gastos en varias monedas"],
        ],
        "/tools/dolar-hoy-argentina": [
            ["/tools/dolar-bcv-hoy", "dólar BCV hoy: tasa oficial y calculadora"],
            ["/blog/paid-in-one-currency-spending-in-another", "ganar y gastar en monedas distintas"],
        ],
        "/tools/dolar-hoy-bolivia": [
            ["/guides/multi-currency-expense-tracker", "gastos en varias monedas"],
            ["/blog/paid-in-one-currency-spending-in-another", "presupuesto con dos monedas"],
        ],
        "/tools/installment-calculator": [
            ["/guides/cuotas-o-contado", "comparar cuotas y contado"],
            ["/blog/app-para-controlar-cuotas", "apps para llevar tus cuotas"],
            ["/countries/argentina", "app para controlar gastos en Argentina"],
        ],
        "/tools/loan-calculator": [["/blog/debt-payoff-tracker", "cómo llevar el control de tus deudas"]],
        "/tools/split-expenses-calculator": [
            ["/guides/budget-app-for-couples", "app de presupuesto para parejas"],
            ["/blog/splitwise-alternative", "las mejores alternativas a Splitwise"],
            ["/blog/tricount-vs-splitwise", "Tricount vs Splitwise"],
        ],
        "/tools/subscription-cost-calculator": [
            ["/blog/what-your-subscriptions-cost-in-a-year", "cuánto cuestan tus suscripciones al año"],
            ["/guides/how-to-cancel-a-subscription", "cómo cancelar una suscripción"],
        ],
    },
    pt: {
        "/compare/copilot": [
            ["/compare/ynab", "Outlayr vs YNAB"],
            ["/pricing", "planos e preços do Outlayr"],
        ],
        "/compare/everydollar": [
            ["/compare/goodbudget", "o Outlayr como alternativa ao Goodbudget"],
            ["/pricing", "quanto custa o Outlayr"],
        ],
        "/compare/fintonic": [["/pricing", "planos grátis e Pro do Outlayr"]],
        "/compare/goodbudget": [
            ["/compare/ynab", "alternativa ao YNAB"],
            ["/compare/everydollar", "o Outlayr como alternativa ao EveryDollar"],
            ["/pricing", "planos e preços do Outlayr"],
        ],
        "/compare/monarch": [
            ["/compare/ynab", "comparação entre Outlayr e YNAB"],
            ["/pricing", "quanto custa o Outlayr"],
        ],
        "/compare/monefy": [
            ["/compare/wallet", "o Outlayr como alternativa ao Wallet by BudgetBakers"],
            ["/pricing", "planos grátis e Pro do Outlayr"],
        ],
        "/compare/money-lover": [
            ["/compare/spendee", "o Outlayr como alternativa ao Spendee"],
            ["/pricing", "planos e preços do Outlayr"],
        ],
        "/compare/pocketguard": [
            ["/compare/money-lover", "o Outlayr como alternativa ao Money Lover"],
            ["/pricing", "quanto custa o Outlayr"],
        ],
        "/compare/rocket-money": [["/pricing", "planos grátis e Pro do Outlayr"]],
        "/compare/spendee": [
            ["/compare/wallet", "Outlayr vs Wallet by BudgetBakers"],
            ["/pricing", "planos e preços do Outlayr"],
        ],
        "/compare/wallet": [
            ["/compare/spendee", "Outlayr vs Spendee"],
            ["/compare/monarch", "o Outlayr como alternativa ao Monarch"],
            ["/pricing", "quanto custa o Outlayr"],
        ],
        "/compare/ynab": [["/pricing", "planos grátis e Pro do Outlayr"]],
        "/guides/50-30-20-rule": [["/compare/goodbudget", "Outlayr vs Goodbudget"]],
        "/guides/best-expense-tracker-apps-brazil": [
            ["/guides/split-expenses", "como dividir a conta com Pix"],
            ["/", "app de controle de gastos Outlayr"],
            ["/pricing", "planos e preços do Outlayr"],
        ],
        "/guides/expense-tracker-template": [["/blog/controle-financeiro-pelo-app", "app de controle financeiro"]],
        "/guides/split-expenses": [
            ["/guides/best-expense-tracker-apps-brazil", "o melhor app de controle financeiro no Brasil"],
            ["/compare/spendee", "alternativa ao Spendee"],
            ["/compare/wallet", "alternativa ao Wallet by BudgetBakers"],
            ["/compare/monefy", "o Outlayr como alternativa ao Monefy"],
        ],
        "/help/can-i-track-expenses-in-several-currencies": [
            ["/compare/wallet", "o Outlayr como alternativa ao Wallet by BudgetBakers"],
        ],
        "/help/does-outlayr-link-my-bank": [["/compare/fintonic", "o Outlayr como alternativa ao Fintonic"]],
        "/help/how-do-i-add-an-expense-by-voice": [
            ["/compare/monefy", "Outlayr vs Monefy"],
            ["/help/how-do-i-scan-a-receipt", "como escanear um recibo"],
        ],
        "/help/how-do-i-scan-a-receipt": [
            ["/compare/wallet", "Outlayr vs Wallet by BudgetBakers"],
            ["/help/how-do-i-add-an-expense-by-voice", "como adicionar um gasto por voz"],
            ["/help/how-does-apple-pay-logging-work", "como funciona o registro com Apple Pay"],
        ],
        "/help/how-do-i-track-an-installment-purchase": [["/compare/wallet", "alternativa ao Wallet by BudgetBakers"]],
        "/help/how-do-subscription-reminders-work": [
            ["/compare/rocket-money", "o Outlayr como alternativa ao Rocket Money"],
        ],
        "/help/how-does-apple-pay-logging-work": [
            ["/compare/copilot", "o Outlayr como alternativa ao Copilot"],
            ["/help/how-do-i-scan-a-receipt", "escanear recibos com o Outlayr"],
        ],
        "/tools/50-30-20-budget-calculator": [
            ["/compare/goodbudget", "alternativa ao Goodbudget"],
            ["/guides/50-30-20-rule", "regra 50/30/20 para dividir o salário"],
            ["/blog/app-de-orcamento", "app de orçamento"],
        ],
        "/tools/installment-calculator": [
            ["/compare/wallet", "o Outlayr como alternativa ao Wallet by BudgetBakers"],
            ["/blog/controle-financeiro-pelo-app", "app de controle financeiro"],
        ],
        "/tools/split-expenses-calculator": [["/guides/split-expenses", "dividir conta em 7 passos"]],
        "/tools/subscription-cost-calculator": [
            ["/compare/rocket-money", "Outlayr vs Rocket Money"],
            ["/blog/controle-financeiro-pelo-app", "app de controle financeiro"],
        ],
    },
    fr: {
        "/compare/copilot": [
            ["/compare/ynab", "Outlayr vs YNAB"],
            ["/pricing", "offres et tarifs d’Outlayr"],
        ],
        "/compare/everydollar": [
            ["/compare/goodbudget", "Outlayr comme alternative à Goodbudget"],
            ["/pricing", "combien coûte Outlayr"],
            ["/", "application de budget open source"],
        ],
        "/compare/fintonic": [["/pricing", "formules gratuite et Pro d’Outlayr"]],
        "/compare/goodbudget": [
            ["/compare/ynab", "alternative à YNAB"],
            ["/compare/everydollar", "Outlayr comme alternative à EveryDollar"],
            ["/pricing", "offres et tarifs d’Outlayr"],
        ],
        "/compare/monarch": [
            ["/compare/ynab", "comparatif Outlayr et YNAB"],
            ["/pricing", "combien coûte Outlayr"],
        ],
        "/compare/monefy": [
            ["/compare/wallet", "Outlayr comme alternative à Wallet by BudgetBakers"],
            ["/pricing", "formules gratuite et Pro d’Outlayr"],
        ],
        "/compare/money-lover": [
            ["/compare/spendee", "Outlayr comme alternative à Spendee"],
            ["/pricing", "offres et tarifs d’Outlayr"],
        ],
        "/compare/pocketguard": [
            ["/compare/money-lover", "Outlayr comme alternative à Money Lover"],
            ["/pricing", "combien coûte Outlayr"],
        ],
        "/compare/rocket-money": [["/pricing", "formules gratuite et Pro d’Outlayr"]],
        "/compare/spendee": [
            ["/compare/wallet", "Outlayr vs Wallet by BudgetBakers"],
            ["/pricing", "offres et tarifs d’Outlayr"],
        ],
        "/compare/wallet": [
            ["/compare/spendee", "Outlayr vs Spendee"],
            ["/compare/monarch", "Outlayr comme alternative à Monarch"],
            ["/pricing", "combien coûte Outlayr"],
        ],
        "/compare/ynab": [["/pricing", "formules gratuite et Pro d’Outlayr"]],
        "/guides/best-budget-apps-canada": [["/", "application de suivi des dépenses Outlayr"]],
        "/guides/best-budget-apps-france": [
            ["/compare/fintonic", "Outlayr comme alternative à Fintonic"],
            ["/", "application de budget"],
        ],
        "/guides/expense-tracker-template": [
            ["/guides/best-budget-apps-france", "la meilleure application de budget en France"],
        ],
        "/help/can-i-track-expenses-in-several-currencies": [
            ["/compare/wallet", "alternative à Wallet by BudgetBakers"],
        ],
        "/help/does-outlayr-link-my-bank": [["/compare/fintonic", "Outlayr vs Fintonic"]],
        "/help/how-do-i-add-an-expense-by-voice": [
            ["/compare/monefy", "Outlayr comme alternative à Monefy"],
            ["/help/how-do-i-scan-a-receipt", "comment scanner un ticket"],
        ],
        "/help/how-do-i-scan-a-receipt": [
            ["/compare/wallet", "Outlayr comme alternative à Wallet by BudgetBakers"],
            ["/help/how-do-i-add-an-expense-by-voice", "comment ajouter une dépense à la voix"],
            ["/help/how-does-apple-pay-logging-work", "comment fonctionne l’enregistrement Apple Pay"],
        ],
        "/help/how-do-i-track-an-installment-purchase": [["/compare/wallet", "Outlayr vs Wallet by BudgetBakers"]],
        "/help/how-do-subscription-reminders-work": [
            ["/compare/rocket-money", "Outlayr comme alternative à Rocket Money"],
        ],
        "/help/how-does-apple-pay-logging-work": [
            ["/compare/copilot", "Outlayr comme alternative à Copilot"],
            ["/help/how-do-i-scan-a-receipt", "scanner un ticket avec Outlayr"],
        ],
        "/tools/50-30-20-budget-calculator": [["/compare/goodbudget", "Outlayr vs Goodbudget"]],
        "/tools/installment-calculator": [
            ["/compare/wallet", "alternative à Wallet by BudgetBakers"],
            ["/blog/application-depenses", "application de dépenses"],
        ],
        "/tools/split-expenses-calculator": [["/compare/spendee", "alternative à Spendee"]],
        "/tools/subscription-cost-calculator": [["/compare/rocket-money", "Outlayr vs Rocket Money"]],
    },
    de: {
        "/compare/copilot": [
            ["/compare/ynab", "Outlayr vs. YNAB"],
            ["/pricing", "Tarife und Preise von Outlayr"],
        ],
        "/compare/everydollar": [
            ["/compare/goodbudget", "Outlayr als Alternative zu Goodbudget"],
            ["/pricing", "was Outlayr kostet"],
        ],
        "/compare/fintonic": [["/pricing", "Gratis- und Pro-Tarife von Outlayr"]],
        "/compare/goodbudget": [
            ["/compare/ynab", "Alternative zu YNAB"],
            ["/compare/everydollar", "Outlayr als Alternative zu EveryDollar"],
            ["/pricing", "Tarife und Preise von Outlayr"],
        ],
        "/compare/monarch": [
            ["/compare/ynab", "Outlayr und YNAB im Vergleich"],
            ["/pricing", "was Outlayr kostet"],
        ],
        "/compare/monefy": [
            ["/compare/wallet", "Outlayr als Alternative zu Wallet by BudgetBakers"],
            ["/pricing", "Gratis- und Pro-Tarife von Outlayr"],
        ],
        "/compare/money-lover": [
            ["/compare/spendee", "Outlayr als Alternative zu Spendee"],
            ["/pricing", "Tarife und Preise von Outlayr"],
        ],
        "/compare/pocketguard": [
            ["/compare/money-lover", "Outlayr als Alternative zu Money Lover"],
            ["/pricing", "was Outlayr kostet"],
        ],
        "/compare/rocket-money": [["/pricing", "Gratis- und Pro-Tarife von Outlayr"]],
        "/compare/spendee": [
            ["/compare/wallet", "Outlayr vs. Wallet by BudgetBakers"],
            ["/pricing", "Tarife und Preise von Outlayr"],
        ],
        "/compare/wallet": [
            ["/compare/spendee", "Outlayr vs. Spendee"],
            ["/compare/monarch", "Outlayr als Alternative zu Monarch"],
            ["/pricing", "was Outlayr kostet"],
        ],
        "/compare/ynab": [["/pricing", "Gratis- und Pro-Tarife von Outlayr"]],
        "/guides/expense-tracker-template": [["/compare/wallet", "Alternative zu Wallet by BudgetBakers"]],
        "/help/can-i-track-expenses-in-several-currencies": [
            ["/compare/wallet", "Outlayr als Alternative zu Wallet by BudgetBakers"],
        ],
        "/help/does-outlayr-link-my-bank": [["/compare/fintonic", "Outlayr als Alternative zu Fintonic"]],
        "/help/how-do-i-add-an-expense-by-voice": [
            ["/compare/monefy", "Outlayr als Alternative zu Monefy"],
            ["/help/how-do-i-scan-a-receipt", "Belege scannen"],
        ],
        "/help/how-do-i-scan-a-receipt": [
            ["/compare/wallet", "Outlayr vs. Wallet by BudgetBakers"],
            ["/help/how-do-i-add-an-expense-by-voice", "Ausgaben per Sprache hinzufügen"],
            ["/help/how-does-apple-pay-logging-work", "so funktioniert die Apple-Pay-Erfassung"],
        ],
        "/help/how-do-i-track-an-installment-purchase": [["/compare/wallet", "Alternative zu Wallet by BudgetBakers"]],
        "/help/how-do-subscription-reminders-work": [
            ["/compare/rocket-money", "Outlayr als Alternative zu Rocket Money"],
        ],
        "/help/how-does-apple-pay-logging-work": [
            ["/compare/copilot", "Outlayr als Alternative zu Copilot"],
            ["/help/how-do-i-scan-a-receipt", "einen Beleg mit Outlayr scannen"],
        ],
        "/tools/50-30-20-budget-calculator": [
            ["/compare/goodbudget", "Outlayr vs. Goodbudget"],
            ["/blog/haushaltsbuch-app", "Haushaltsbuch-App"],
        ],
        "/tools/installment-calculator": [["/compare/wallet", "Outlayr als Alternative zu Wallet by BudgetBakers"]],
        "/tools/split-expenses-calculator": [["/compare/spendee", "Alternative zu Spendee"]],
        "/tools/subscription-cost-calculator": [["/compare/rocket-money", "Outlayr vs. Rocket Money"]],
    },
};

// They replace the Tier 3 cards that `related` in the CMS still lists on these pages.
export const CARDS: ByLocale<Readonly<Record<string, readonly PageRef[]>>> = {
    en: {
        "/countries/argentina": ["/countries/mexico"],
        "/countries/colombia": ["/guides/best-expense-tracker-apps"],
        "/countries/mexico": ["/countries/argentina", "/guides/best-expense-tracker-apps"],
        "/countries/venezuela": ["/countries/colombia"],
        "/guides/best-budget-apps-france": ["/guides/best-expense-tracker-apps", "/guides/budget-planner"],
        "/guides/best-expense-tracker-apps": ["/guides/budget-app-for-couples"],
        "/guides/best-expense-tracker-apps-brazil": [
            "/guides/best-expense-tracker-apps",
            "/countries/mexico",
            "/guides/budget-planner",
        ],
        "/guides/best-expense-tracker-apps-latin-america": ["/guides/multi-currency-expense-tracker"],
        "/guides/budget-app-for-couples": ["/guides/best-expense-tracker-apps"],
        "/guides/budget-app-without-bank-account": ["/guides/income-and-expense-tracker"],
        "/guides/budget-planner": ["/compare/goodbudget"],
        "/guides/how-much-do-budget-apps-cost": ["/guides/best-subscription-tracker-apps"],
    },
    es: {
        "/countries/argentina": ["/guides/app-para-controlar-gastos-argentina", "/guides/cuotas-o-contado"],
        "/countries/colombia": ["/guides/cuotas-o-contado", "/guides/best-expense-tracker-apps"],
        "/countries/mexico": ["/guides/cuotas-o-contado", "/guides/best-expense-tracker-apps"],
        "/countries/venezuela": ["/countries/colombia", "/guides/cuotas-o-contado"],
        "/guides/best-budget-apps-france": ["/guides/best-expense-tracker-apps", "/guides/budget-planner"],
        "/guides/best-expense-tracker-apps-brazil": [
            "/guides/best-expense-tracker-apps",
            "/guides/cuotas-o-contado",
            "/guides/budget-planner",
        ],
        "/guides/best-expense-tracker-apps-latin-america": [
            "/guides/cuotas-o-contado",
            "/guides/multi-currency-expense-tracker",
        ],
        "/guides/budget-app-for-couples": ["/guides/best-expense-tracker-apps"],
        "/guides/budget-planner": ["/compare/goodbudget"],
        "/guides/how-much-do-budget-apps-cost": ["/guides/best-subscription-tracker-apps"],
        "/guides/mint-alternative": ["/guides/best-expense-tracker-apps"],
        "/guides/plata-prestada-a-un-amigo": ["/guides/best-expense-tracker-apps"],
    },
    pt: {
        "/guides/best-expense-tracker-apps-brazil": ["/compare/goodbudget"],
    },
    fr: {
        "/guides/best-budget-apps-france": ["/compare/goodbudget"],
    },
};

interface Topic {
    pillar: TieredLink;
    posts: readonly string[];
}

// Slugs as published in each language; a post hands readers to the next one of its topic.
export const TOPICS: ByLocale<readonly Topic[]> = {
    en: [
        {
            pillar: ["/guides/best-subscription-tracker-apps", "apps that track your subscriptions"],
            posts: [
                "subscription-price-increase-tracker",
                "bobby-subscription-tracker-alternative",
                "what-your-subscriptions-cost-in-a-year",
                "pruebas-gratis",
            ],
        },
        {
            pillar: ["/compare/rocket-money", "Outlayr as a Rocket Money alternative"],
            posts: ["free-rocket-money-alternative", "what-happened-to-truebill", "monarch-vs-rocket-money"],
        },
        {
            pillar: ["/guides/ynab-alternatives", "YNAB alternatives, by what you need"],
            posts: [
                "ynab-vs-monarch",
                "ynab-vs-everydollar",
                "monarch-vs-copilot",
                "quicken-simplifi-alternative",
                "finanzguru-alternative",
                "zero-based-budget-app",
            ],
        },
        {
            pillar: ["/guides/budget-planner", "how to plan a budget in Outlayr"],
            posts: [
                "how-to-make-a-budget",
                "budgeting-for-beginners",
                "weekly-budget-app",
                "spending-pace-budget-tracker",
                "kakeibo-budget-app",
                "sinking-funds-tracker",
                "emergency-fund-tracker",
                "budgeting-on-a-small-uneven-income",
            ],
        },
        {
            pillar: ["/guides/income-and-expense-tracker", "tracking income and expenses together"],
            posts: [
                "year-end-spending-review",
                "propositos-de-ano-nuevo",
                "no-spend-january",
                "52-week-savings-challenge",
                "presupuesto-navideno",
            ],
        },
        {
            pillar: ["/guides/best-budget-apps", "the best budget apps compared"],
            posts: [
                "budget-app-for-freelancers",
                "side-hustle-expense-tracker",
                "student-budget-app",
                "budgeting-app-for-adhd",
                "budget-widgets-iphone-android",
                "spreadsheet-vs-expense-tracker-app",
            ],
        },
        {
            pillar: ["/guides/budget-app-for-couples", "budget app for couples"],
            posts: [
                "one-budget-for-two-or-six",
                "wedding-budget-app",
                "splitwise-alternative",
                "tricount-vs-splitwise",
                "deudas-entre-amigos",
            ],
        },
        {
            pillar: ["/guides/best-expense-tracker-apps", "the best expense tracker apps"],
            posts: [
                "credit-card-expense-tracker",
                "installment-tracker-app",
                "debt-payoff-tracker",
                "pago-minimo-tarjeta",
                "cash-expense-tracker",
                "gastos-hormiga",
                "grocery-budget-app",
                "import-bank-statement-csv-pdf-budget-app",
            ],
        },
        {
            pillar: ["/guides/multi-currency-expense-tracker", "multi-currency expense tracker"],
            posts: [
                "paid-in-one-currency-spending-in-another",
                "spending-abroad-without-losing-the-thread",
                "two-currencies-and-30-captures-free",
                "when-bs-could-mean-two-currencies",
            ],
        },
        {
            pillar: ["/guides/ai-expense-tracker", "AI expense tracker"],
            posts: [
                "voice-entries-in-any-language",
                "reading-bank-notifications-with-ai",
                "bank-texts-that-log-themselves",
                "haiku-first-ai-suggestions",
                "ai-assistant-expense-tracker-mcp",
            ],
        },
        {
            pillar: ["/guides/best-open-source-expense-tracker-apps", "open source expense trackers"],
            posts: [
                "the-home-page-is-the-real-app",
                "moving-a-react-native-app-to-effect",
                "web-deploys-from-9-minutes-to-under-3",
            ],
        },
    ],
    es: [
        {
            pillar: ["/guides/best-subscription-tracker-apps", "apps para controlar tus suscripciones"],
            posts: [
                "controlar-subidas-precio-suscripciones",
                "bobby-subscription-tracker-alternative",
                "what-your-subscriptions-cost-in-a-year",
                "pruebas-gratis",
            ],
        },
        {
            pillar: ["/compare/rocket-money", "Outlayr como alternativa a Rocket Money"],
            posts: ["free-rocket-money-alternative", "what-happened-to-truebill", "monarch-vs-rocket-money"],
        },
        {
            pillar: ["/guides/ynab-alternatives", "alternativas a YNAB, según lo que necesitas"],
            posts: [
                "ynab-vs-monarch",
                "ynab-vs-everydollar",
                "monarch-vs-copilot",
                "quicken-simplifi-alternative",
                "zero-based-budget-app",
            ],
        },
        {
            pillar: ["/guides/budget-planner", "cómo armar un presupuesto en Outlayr"],
            posts: [
                "como-hacer-un-presupuesto",
                "budgeting-for-beginners",
                "weekly-budget-app",
                "ritmo-de-gasto-presupuesto",
                "metodo-kakeibo-app",
                "sinking-funds-tracker",
                "fondo-de-emergencia-app",
                "budgeting-on-a-small-uneven-income",
            ],
        },
        {
            pillar: ["/guides/best-budget-apps", "las mejores apps de presupuesto"],
            posts: [
                "revision-gastos-fin-de-ano",
                "propositos-de-ano-nuevo",
                "cuesta-de-enero",
                "no-spend-january",
                "52-week-savings-challenge",
                "presupuesto-navideno",
                "aguinaldo",
            ],
        },
        {
            pillar: ["/guides/how-much-do-budget-apps-cost", "cuánto cuestan las apps de presupuesto"],
            posts: [
                "budget-app-for-freelancers",
                "app-gastos-ingresos-extra",
                "student-budget-app",
                "budgeting-app-for-adhd",
                "widgets-presupuesto-iphone-android",
                "spreadsheet-vs-expense-tracker-app",
            ],
        },
        {
            pillar: ["/guides/budget-app-for-couples", "app de presupuesto para parejas"],
            posts: [
                "one-budget-for-two-or-six",
                "app-presupuesto-boda",
                "splitwise-alternative",
                "tricount-vs-splitwise",
            ],
        },
        {
            pillar: ["/guides/cuotas-o-contado", "cuándo conviene comprar en cuotas"],
            posts: [
                "app-para-controlar-cuotas",
                "app-control-gastos-tarjeta-credito",
                "pago-minimo-tarjeta",
                "debt-payoff-tracker",
            ],
        },
        {
            pillar: ["/guides/plata-prestada-a-un-amigo", "cómo anotar la plata que prestaste"],
            posts: ["deudas-entre-amigos"],
        },
        {
            pillar: ["/guides/best-expense-tracker-apps", "la mejor app para controlar gastos"],
            posts: [
                "app-control-gastos-efectivo",
                "gastos-hormiga",
                "app-presupuesto-supermercado",
                "importar-extracto-bancario-csv-pdf-app",
            ],
        },
        {
            pillar: ["/guides/multi-currency-expense-tracker", "control de gastos en varias monedas"],
            posts: [
                "paid-in-one-currency-spending-in-another",
                "spending-abroad-without-losing-the-thread",
                "two-currencies-and-30-captures-free",
                "when-bs-could-mean-two-currencies",
            ],
        },
        {
            pillar: ["/guides/ai-expense-tracker", "control de gastos con IA"],
            posts: [
                "voice-entries-in-any-language",
                "reading-bank-notifications-with-ai",
                "bank-texts-that-log-themselves",
                "haiku-first-ai-suggestions",
                "app-gastos-asistente-ia-mcp",
            ],
        },
        {
            pillar: ["/guides/best-open-source-expense-tracker-apps", "apps de gastos de código abierto"],
            posts: [
                "the-home-page-is-the-real-app",
                "moving-a-react-native-app-to-effect",
                "web-deploys-from-9-minutes-to-under-3",
            ],
        },
    ],
    pt: [
        {
            pillar: ["/compare/rocket-money", "o Outlayr como alternativa ao Rocket Money"],
            posts: ["controle-de-assinaturas", "pruebas-gratis"],
        },
        {
            pillar: ["/guides/split-expenses", "como dividir a conta com Pix"],
            posts: ["controle-financeiro-casal", "deudas-entre-amigos"],
        },
        {
            pillar: ["/compare/goodbudget", "o Outlayr como alternativa ao Goodbudget"],
            posts: [
                "app-de-orcamento",
                "student-budget-app",
                "propositos-de-ano-nuevo",
                "no-spend-january",
                "presupuesto-navideno",
            ],
        },
        {
            pillar: ["/guides/best-expense-tracker-apps-brazil", "o melhor app de controle financeiro no Brasil"],
            posts: [
                "controle-financeiro-pelo-app",
                "planilha-ou-app-de-controle-financeiro",
                "alternativas-mobills-organizze",
                "gastos-hormiga",
                "pago-minimo-tarjeta",
            ],
        },
    ],
    fr: [
        {
            pillar: ["/compare/rocket-money", "Outlayr comme alternative à Rocket Money"],
            posts: ["suivi-des-abonnements", "pruebas-gratis"],
        },
        {
            pillar: ["/compare/spendee", "Outlayr comme alternative à Spendee"],
            posts: ["budget-couple", "deudas-entre-amigos"],
        },
        {
            pillar: ["/guides/best-budget-apps-france", "la meilleure application de budget en France"],
            posts: [
                "application-gestion-budget-gratuite",
                "application-depenses",
                "alternatives-bankin-linxo",
                "gastos-hormiga",
                "pago-minimo-tarjeta",
            ],
        },
        {
            pillar: ["/compare/goodbudget", "Outlayr comme alternative à Goodbudget"],
            posts: ["student-budget-app", "propositos-de-ano-nuevo", "no-spend-january", "presupuesto-navideno"],
        },
    ],
    de: [
        {
            pillar: ["/compare/rocket-money", "Outlayr als Alternative zu Rocket Money"],
            posts: ["abos-verwalten", "pruebas-gratis"],
        },
        {
            pillar: ["/compare/wallet", "Outlayr als Alternative zu Wallet by BudgetBakers"],
            posts: [
                "haushaltsbuch-app",
                "ausgaben-tracker-app",
                "finanzguru-alternative",
                "gastos-hormiga",
                "pago-minimo-tarjeta",
                "deudas-entre-amigos",
            ],
        },
        {
            pillar: ["/compare/goodbudget", "Outlayr als Alternative zu Goodbudget"],
            posts: ["student-budget-app", "propositos-de-ano-nuevo", "no-spend-january", "presupuesto-navideno"],
        },
    ],
};

type Renames = ByLocale<Readonly<Record<string, Readonly<Record<string, string>>>>>;

/** Words for a card in place of its target's title, by page and target. */
const CARD_NAMES: Renames = {
    es: {
        "/guides/what-is-rocket-money": { "/compare/rocket-money": "Alternativa a Rocket Money" },
        "/tools/subscription-cost-calculator": {
            "/guides/best-subscription-tracker-apps": "Gestor de suscripciones con recordatorios",
        },
    },
};

export const cardName = (page: string, target: string, locale: SiteLocale) => CARD_NAMES[locale]?.[page]?.[target];

/** Words for a link in CMS text in place of its own, by page and the words it has. */
const ANCHORS: Renames = {
    en: { "/guides/free-open-source-ynab-alternatives": { details: "Outlayr as a YNAB alternative" } },
};

export const anchorFor = (page: string, words: string, locale: SiteLocale) => ANCHORS[locale]?.[page]?.[words];

const topicOf = (path: string, locale: SiteLocale) =>
    TOPICS[locale]?.find(({ posts }) => posts.some((slug) => path === `/blog/${slug}`));

/** The links a page adds, minus those it already carries. Their targets may not be published in its language. */
export function tieredLinks(page: string, locale: SiteLocale, linked: ReadonlySet<string>): TieredLink[] {
    const pillar = topicOf(page, locale)?.pillar;
    const links = LINKS[locale]?.[page] ?? (pillar ? [pillar] : []);
    return links.filter(([to]) => !linked.has(to));
}

/** The related pages to show as cards: a Tier 2 page trades the ones that inform for its own replacements. */
export function relatedPages(
    page: string,
    locale: SiteLocale,
    { linked, related }: { linked: ReadonlySet<string>; related: readonly PageRef[] }
): PageRef[] {
    const replacements = (CARDS[locale]?.[page] ?? []).filter((path) => !linked.has(path));
    return [...new Set([...related.filter((path) => !leadsDown(page, path)), ...replacements])];
}

/** The other posts on a post's topic, starting with the one after it. */
export function topicPosts(slug: string, locale: SiteLocale): readonly string[] {
    const posts = topicOf(`/blog/${slug}`, locale)?.posts ?? [];
    const at = posts.indexOf(slug);
    return [...posts.slice(at + 1), ...posts.slice(0, at)];
}
