import { MAX_INSTALLMENT_COUNT } from "@outlayr/money/installment-draft";
import type { EveryOption } from "@outlayr/money/installment-draft";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";

import { clampDate, draftCurrency, normalizeDomain } from "./ledgerPrompt";
import type { LedgerContext } from "./ledgerPrompt";
import { GUIDE_TOPICS, OpenScreen, ORI_SCREENS, SettingStep } from "./voiceDraft";
import type { Guide, SaidPurchase, SetupStep } from "./voiceDraft";
import {
    amountOf,
    everyCategory,
    isReadable,
    isSetupStep,
    known,
    name,
    pairs,
    recurrenceOf,
    saidIn,
} from "./voiceStep";
import type { SetField, SetupStepOutput, StepOutput } from "./voiceStep";

export const SETUP_RULES = [
    'These change the app itself, and are always a plan too, with pick "one":',
    'kind "account" is one of their own accounts, or "creditAccount" for a credit card or anything they owe on. do is "add" for a new one: merchant is its name, amount what it holds or owes now and currency, both only when said. When a new one is with a company, like a bank, card, wallet or app, set also has brand, its name as the company writes it, and domain, its own website: give them too when the name sounds like one you know but was heard wrong ("Revoluto" is brand Revolut), and keep merchant as they said it. When the name also has a person, a number or what the account is for, brand is the company alone ("Chase Alice Personal Savings" is brand Chase, domain chase.com). For a company you do not know, or whose website you are not sure of, give brand alone, as they said it, and leave domain out: it is then looked up on the web. So leave both out for any name that is not clearly a company: what the money is for or where it is kept, like savings, cash, payroll, house or a trip, and a person or a nickname, like Mom or Andrea. do is "edit" to rename one, with matching in find its name now and merchant the new name; "archive" to put one away; "delete" to delete one. To only move or spend money is never this.',
    'kind "category" is for spending and "incomeCategory" for income: do is "add" for a new one, with merchant its name and categoryName the one it goes inside, when said; "edit" to rename one, with matching in find its name now and merchant the new name; "delete" to delete one.',
    'kind "setting" has do "edit" and in set the setting and its value: "reminders" (the daily one to log), "budgetAlerts" and "hideAmounts" (amounts hidden from view) take "on" or "off", "currency" a code, and "theme" is "light", "dark" or "system". Any other setting, like the app icon, the language or the clock, is kind "screen" with screen "settings".',
    `kind "screen" has do "add" and is for when they ask to open or go to a part of the app, or to do something only its own screen does. It is the only step of its plan. screen is one of ${ORI_SCREENS.join(", ")}. "account" is one of theirs, with accountName; "banks" links a bank; "plan" is Pro: buying, changing or cancelling it; "profile" is their Outlayr account: signing in or out, email, password, deleting it; "erase" deletes all their data; "exchange" records money they changed from one currency to another, with amount and currency what they gave, when said; "newInstallments" records a new purchase they are paying in installments, even with no amount said, and has its own fields, below; "deleted" has what was deleted; "restore" brings back a backup; "sync" is for several devices. Asking how much there is of something is a question, not a screen.`,
    'With screen "newInstallments", kind is still "screen", never "expense", and set also has each of these that was said, and nothing that was not: merchant is what they bought, with the shop when they name one ("TV at Best Buy"); accountName the installment app or card it is paid with, like Cashea, Klarna or their Visa, even one missing from accounts, and never as the merchant; amount the whole price; count how many installments; each what one installment is ("6 payments of 50" is count 6 and each 50, with no amount: never multiply them, and never give each as the amount); currency the one those are in; upfront what they pay first, as an amount, or a percentage like "40%" ("half" is "50%"), and "0" when they say there is none; recurrence how often they pay ("14 day", "2 week", "1 month"; "quincenal" is "15 day"), or days for two days of the month ("1 16", with 31 for the last day); date the day they bought it; categoryName only when they name a category themselves.',
    `kind "guide" has do "add" and is for when they ask how or where something is done in this app, or whether it can be done ("how do I set a budget?", "where do I change my currency?", "can I import from Excel?"): they want it explained, not done, so it is never the change itself or a screen. It is the only step of its plan, and set has topic, one of ${GUIDE_TOPICS.join(", ")}. "account" is one that holds money, "creditCard" a card and "loan" a loan with payments; "autolog" is purchases recorded by themselves from the bank's or Apple Pay's notifications; "debt" is money someone owes them and "owe" money they owe someone; "expense" is writing in an expense and "income" an income; "receipt" is reading one from a photo; "recurring" is one that repeats, like a subscription; "undelete" is getting back what was deleted; "plan" is Pro. When none of them is what they ask about, leave topic out and give the closest screen.`,
];

const settingStep = Schema.decodeUnknownOption(SettingStep);
const isScreen = Schema.is(Schema.Literals(ORI_SCREENS));
const isTopic = Schema.is(Schema.Literals(GUIDE_TOPICS));
const openScreen = Schema.decodeUnknownOption(OpenScreen);

type Said = ReturnType<typeof saidIn<SetupStepOutput["find"][number]["field"] | SetField>>;

const SWITCHES: ReadonlySet<string> = new Set(["on", "off"]);
const THEMES: ReadonlySet<string> = new Set(["dark", "light", "system"]);

/** What was exchanged. In a currency that cannot be told, the amount says nothing. */
function givenIn({ amount, currency: spoken, screen }: Said, context: LedgerContext) {
    const { currency, unresolved } = draftCurrency(spoken ?? null, context.currency);
    const read = screen === "exchange" && !unresolved ? amountOf(amount) : null;
    return read === null ? undefined : { amount: read, currency: currency ?? context.currency };
}

const EVERY: ReadonlyMap<string, EveryOption> = new Map([
    ["1 month", "monthly"],
    ["1 week", "weekly"],
    ["14 day", "days14"],
    ["15 day", "days15"],
    ["2 week", "days14"],
    ["7 day", "weekly"],
]);

// "The 15th and the 30th" is how the last day of the month is usually said.
const TWICE_A_MONTH: ReadonlyMap<string, EveryOption> = new Map([
    ["1 16", "firstAndSixteenth"],
    ["15 30", "fifteenthAndLast"],
    ["15 31", "fifteenthAndLast"],
]);

function everyIn({ days, recurrence }: Said): EveryOption | null {
    const [first, second] = (days?.match(/\d+/gu) ?? []).map(Number).toSorted((a, b) => a - b);
    if (first !== undefined && second !== undefined) {
        return TWICE_A_MONTH.get(`${first} ${second}`) ?? null;
    }
    const spoken = recurrenceOf(recurrence);
    return spoken === null ? null : (EVERY.get(`${spoken.every} ${spoken.unit}`) ?? null);
}

const SHARE = /^(\d{1,2}(?:\.\d+)?) ?%$/u;

function upfrontIn(value: string | undefined): SaidPurchase["upfront"] {
    const [, percent] = SHARE.exec(value?.trim() ?? "") ?? [];
    if (Number(percent ?? value) === 0) {
        return { amount: 0 };
    }
    if (percent !== undefined) {
        return { share: Number(percent) / 100 };
    }
    const amount = amountOf(value);
    return amount === null ? null : { amount };
}

// The longest plan the app takes, paid monthly, may have been bought that long ago.
const MAX_DAYS_SINCE_PURCHASE = (MAX_INSTALLMENT_COUNT / 12) * 366;

/** What cannot be told is left out: the person reviews the sheet before anything is saved. */
function purchaseIn(said: Said, context: LedgerContext): SaidPurchase | undefined {
    if (said.screen !== "newInstallments") {
        return undefined;
    }
    const { currency, unresolved } = draftCurrency(said.currency ?? null, context.currency);
    const count = Number(said.count);
    const each = unresolved ? null : amountOf(said.each);
    const price = unresolved ? null : amountOf(said.amount);
    const upfront = upfrontIn(said.upfront);
    return {
        // No price is as low as one of its installments, so that one was read twice.
        amount: price !== null && each !== null && price <= each && count !== 1 ? null : price,
        categoryName: known(said.categoryName, everyCategory(context)),
        count: Number.isInteger(count) && count >= 1 && count <= MAX_INSTALLMENT_COUNT ? count : null,
        currency: unresolved || said.currency === undefined ? null : (currency ?? context.currency),
        date:
            said.date !== undefined && clampDate(said.date, context.today, MAX_DAYS_SINCE_PURCHASE, 1) === said.date
                ? said.date
                : null,
        each,
        every: everyIn(said),
        name: name(said.merchant),
        upfront: unresolved && upfront !== null && "amount" in upfront && upfront.amount > 0 ? null : upfront,
    };
}

/** The part of the app a request is for. Deleting an account or a category asks there what to do with its entries. */
export function normalizeOpen(steps: readonly StepOutput[], context: LedgerContext): OpenScreen | null {
    const [step] = steps;
    if (step === undefined || steps.length > 1 || !(isReadable(step.find) && isReadable(step.set))) {
        return null;
    }
    const said = { ...saidIn(step.find), ...saidIn(step.set) };
    const accountName = (value: string | undefined) => known(value, context.accounts, true);
    // The model can call the purchase an expense too. Filed as one, it would lose its installments.
    const buys = step.do === "add" && said.screen === "newInstallments";
    if (step.kind === "screen" || buys) {
        return Option.getOrNull(
            openScreen({
                accountName: accountName(said.accountName),
                given: givenIn(said, context),
                purchase: purchaseIn(said, context),
                screen: said.screen,
            })
        );
    }
    if (!isSetupStep(step) || step.do !== "delete" || step.kind === "setting") {
        return null;
    }
    return step.kind === "category" || step.kind === "incomeCategory"
        ? { accountName: null, screen: "categories" }
        : { accountName: accountName(said.matching ?? said.accountName ?? said.merchant), screen: "account" };
}

/** Asked about several things, the first one is explained. */
export function normalizeGuide(steps: readonly StepOutput[]): Guide | null {
    const [step] = steps;
    if (step === undefined || steps.some(({ kind }) => kind !== "guide")) {
        return null;
    }
    const { screen, topic } = saidIn(step.set);
    const guide = { screen: isScreen(screen) ? screen : null, topic: isTopic(topic) ? topic : null };
    return guide.screen === null && guide.topic === null ? null : guide;
}

function settingOf(setting: string | undefined, spoken: string, context: LedgerContext): SetupStep | null {
    if (setting === "currency") {
        const { currency, unresolved } = draftCurrency(spoken, context.currency);
        return unresolved ? null : { do: "setting", setting, value: currency ?? context.currency };
    }
    const value = spoken.trim().toLowerCase();
    return (setting === "theme" ? THEMES : SWITCHES).has(value)
        ? Option.getOrNull(settingStep({ do: "setting", setting, value }))
        : null;
}

const MAX_WORDS_ALIKE = 3;

/** Only a picture hangs on it, so one that cannot be read is left out instead of failing the step. */
function brandOf(said: Partial<Record<"brand" | "domain", string>>, called: string) {
    const domain = normalizeDomain(said.domain ?? null);
    const brand = name(said.brand);
    if (brand === null) {
        return {};
    }
    if (domain !== null) {
        return { brand: { domain, name: brand } };
    }
    // The web gets this one. When it is all they call the account, a long one says more than a company.
    const isLabel = brand.toLowerCase() === called.toLowerCase() && brand.split(/\s+/u).length > MAX_WORDS_ALIKE;
    return isLabel ? {} : { company: brand };
}

/** Null when any of it cannot be told. */
export function normalizeSetupStep(step: SetupStepOutput, context: LedgerContext): SetupStep | null {
    const { do: how, find, kind, set } = step;
    if (!(isReadable(find) && isReadable(set))) {
        return null;
    }
    const said = { ...saidIn(find), ...saidIn(set) };
    if (kind === "setting") {
        return settingOf(said.setting, said.value ?? "", context);
    }
    const called = name(said.merchant);
    if (kind === "account" || kind === "creditAccount") {
        const matching = known(said.matching ?? said.accountName, context.accounts, true);
        const base = { amount: null, currency: null, do: "account", isCredit: kind === "creditAccount" } as const;
        if (how === "add") {
            const { currency, unresolved } = draftCurrency(said.currency ?? null, context.currency);
            const amount = said.amount === undefined || Number(said.amount) === 0 ? 0 : amountOf(said.amount);
            const newName = called ?? name(said.accountName);
            return unresolved || amount === null || newName === null
                ? null
                : { ...base, ...brandOf(said, newName), amount, currency, how, matching: null, name: newName };
        }
        if (how === "archive") {
            const meant = matching ?? called;
            return meant === null ? null : { ...base, how, matching: meant, name: null };
        }
        // What it holds, its currency or its look are changed on its own screen.
        const renames = said.amount === undefined && said.currency === undefined;
        return how === "edit" && renames && matching !== null && called !== null
            ? { ...base, how: "rename", matching, name: called }
            : null;
    }
    if (kind === "screen" || kind === "guide" || called === null) {
        return null;
    }
    const income = kind === "incomeCategory";
    const base = { do: "category", income, name: called } as const;
    if (how === "add") {
        const parentName = known(said.categoryName, everyCategory(context));
        return { ...base, how, matching: null, parentName };
    }
    const matching = known(said.matching ?? said.categoryName, everyCategory(context));
    return how === "edit" && matching !== null ? { ...base, how: "rename", matching, parentName: null } : null;
}

/** The step as the model answers it, so a follow-up can copy what it keeps. */
export function setupFields(step: SetupStep) {
    if (step.do === "setting") {
        const { setting, value } = step;
        return { do: "edit", find: [], kind: "setting", pick: "one", set: pairs({ setting, value }) };
    }
    const base = {
        do: step.how === "rename" ? "edit" : step.how,
        find: pairs({ matching: step.matching }),
        pick: "one",
    };
    if (step.do === "account") {
        const { amount, brand, company, currency, isCredit, name: merchant } = step;
        const set = pairs({
            amount,
            brand: brand?.name ?? company ?? null,
            currency,
            domain: brand?.domain ?? null,
            merchant,
        });
        return { ...base, kind: isCredit ? "creditAccount" : "account", set };
    }
    const { income, name: merchant, parentName: categoryName } = step;
    return { ...base, kind: income ? "incomeCategory" : "category", set: pairs({ categoryName, merchant }) };
}
