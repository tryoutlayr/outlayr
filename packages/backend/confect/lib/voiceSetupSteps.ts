import * as Option from "effect/Option";
import * as Schema from "effect/Schema";

import { draftCurrency, normalizeDomain } from "./ledgerPrompt";
import type { LedgerContext } from "./ledgerPrompt";
import { GUIDE_TOPICS, OpenScreen, ORI_SCREENS, SettingStep } from "./voiceDraft";
import type { Guide, SetupStep } from "./voiceDraft";
import { amountOf, everyCategory, isReadable, isSetupStep, known, name, pairs, saidIn } from "./voiceStep";
import type { SetupStepOutput, StepOutput } from "./voiceStep";

export const SETUP_RULES = [
    'These change the app itself, and are always a plan too, with pick "one":',
    'kind "account" is one of their own accounts, or "creditAccount" for a credit card or anything they owe on. do is "add" for a new one: merchant is its name, amount what it holds or owes now and currency, both only when said. When a new one is with a bank, card or app you know, set also has brand, its name as the company writes it, and domain, its own website: give them too when the name sounds like one you know but was heard wrong ("Revoluto" is brand Revolut), and keep merchant as they said it. Leave both out for a plain name like savings or cash, or when you are not sure of the website. do is "edit" to rename one, with matching in find its name now and merchant the new name; "archive" to put one away; "delete" to delete one. To only move or spend money is never this.',
    'kind "category" is for spending and "incomeCategory" for income: do is "add" for a new one, with merchant its name and categoryName the one it goes inside, when said; "edit" to rename one, with matching in find its name now and merchant the new name; "delete" to delete one.',
    'kind "setting" has do "edit" and in set the setting and its value: "reminders" (the daily one to log), "budgetAlerts" and "hideAmounts" (amounts hidden from view) take "on" or "off", "currency" a code, and "theme" is "light", "dark" or "system". Any other setting, like the app icon, the language or the clock, is kind "screen" with screen "settings".',
    `kind "screen" has do "add" and is for when they ask to open or go to a part of the app, or to do something only its own screen does. It is the only step of its plan. screen is one of ${ORI_SCREENS.join(", ")}. "account" is one of theirs, with accountName; "banks" links a bank; "plan" is Pro: buying, changing or cancelling it; "profile" is their Outlayr account: signing in or out, email, password, deleting it; "erase" deletes all their data; "exchange" records money they changed from one currency to another, with amount and currency what they gave, when said; "newInstallments" records a new purchase they are paying in installments, even with no amount said; "deleted" has what was deleted; "restore" brings back a backup; "sync" is for several devices. Asking how much there is of something is a question, not a screen.`,
    `kind "guide" has do "add" and is for when they ask how or where something is done in this app, or whether it can be done ("how do I set a budget?", "where do I change my currency?", "can I import from Excel?"): they want it explained, not done, so it is never the change itself or a screen. It is the only step of its plan, and set has topic, one of ${GUIDE_TOPICS.join(", ")}. "account" is one that holds money, "creditCard" a card and "loan" a loan with payments; "autolog" is purchases recorded by themselves from the bank's or Apple Pay's notifications; "debt" is money someone owes them and "owe" money they owe someone; "expense" is writing in an expense and "income" an income; "receipt" is reading one from a photo; "recurring" is one that repeats, like a subscription; "undelete" is getting back what was deleted; "plan" is Pro. When none of them is what they ask about, leave topic out and give the closest screen.`,
];

const settingStep = Schema.decodeUnknownOption(SettingStep);
const isScreen = Schema.is(Schema.Literals(ORI_SCREENS));
const isTopic = Schema.is(Schema.Literals(GUIDE_TOPICS));
const openScreen = Schema.decodeUnknownOption(OpenScreen);

const SWITCHES: ReadonlySet<string> = new Set(["on", "off"]);
const THEMES: ReadonlySet<string> = new Set(["dark", "light", "system"]);

/** What was exchanged. In a currency that cannot be told, the amount says nothing. */
function givenIn({ amount, currency: spoken, screen }: ReturnType<typeof saidIn>, context: LedgerContext) {
    const { currency, unresolved } = draftCurrency(spoken ?? null, context.currency);
    const read = screen === "exchange" && !unresolved ? amountOf(amount) : null;
    return read === null ? undefined : { amount: read, currency: currency ?? context.currency };
}

/** The part of the app a request is for. Deleting an account or a category asks there what to do with its entries. */
export function normalizeOpen(steps: readonly StepOutput[], context: LedgerContext): OpenScreen | null {
    const [step] = steps;
    if (
        step === undefined ||
        steps.length > 1 ||
        !isSetupStep(step) ||
        !(isReadable(step.find) && isReadable(step.set))
    ) {
        return null;
    }
    const said = { ...saidIn(step.find), ...saidIn(step.set) };
    const accountName = (value: string | undefined) => known(value, context.accounts, true);
    if (step.kind === "screen") {
        return Option.getOrNull(
            openScreen({
                accountName: accountName(said.accountName),
                given: givenIn(said, context),
                screen: said.screen,
            })
        );
    }
    if (step.do !== "delete" || step.kind === "setting") {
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

/** Only a picture hangs on it, so one that cannot be read is left out instead of failing the step. */
function brandOf(said: Partial<Record<"brand" | "domain", string>>) {
    const domain = normalizeDomain(said.domain ?? null);
    const brand = name(said.brand);
    return domain === null || brand === null ? {} : { brand: { domain, name: brand } };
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
                : { ...base, ...brandOf(said), amount, currency, how, matching: null, name: newName };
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
        const { amount, brand, currency, isCredit, name: merchant } = step;
        const set = pairs({ amount, brand: brand?.name ?? null, currency, domain: brand?.domain ?? null, merchant });
        return { ...base, kind: isCredit ? "creditAccount" : "account", set };
    }
    const { income, name: merchant, parentName: categoryName } = step;
    return { ...base, kind: income ? "incomeCategory" : "category", set: pairs({ categoryName, merchant }) };
}
