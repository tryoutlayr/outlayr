import type { Href } from "expo-router";

import type { TranslatableKey } from "@/i18n/catalog";
import type { TranslateFn } from "@/i18n/context";
import type { Guide } from "@/lib/cloud-ai";

import { BALANCES_ACCOUNTS, BALANCES_CATEGORIES } from "./balances";
import { openHref } from "./ori-open";
import { paywallHref } from "./paywall-trigger";

type GuideTopic = NonNullable<Guide["topic"]>;

/** What decides the labels this person sees along the way. */
export interface GuideContext {
    accounts: readonly { currency: string; id: string; name: string }[];
    android: boolean;
    /** Whether a bank's notifications can log a purchase, next to Apple Pay. */
    bankAlerts: boolean;
    /** Whether the menu offers to link a bank, which also renames the row above it. */
    banks: boolean;
    canExchange: boolean;
    /** What the account page shows for their plan: Pro's card, the free limits, or a row while it is not known. */
    plan: "free" | "pro" | "unknown";
}

interface GuideStep {
    key: TranslatableKey;
    /** The app's own labels, so a button renamed there is renamed here too. */
    labels?: Readonly<Record<string, TranslatableKey>>;
}

interface GuideText {
    key: TranslatableKey;
    params?: Readonly<Record<string, string>>;
}

export interface OriGuide {
    /** Said instead of steps when this person cannot do it yet. */
    note?: TranslatableKey;
    /** Null when it is not done in the app. */
    open: { href: Href; place: TranslatableKey } | null;
    steps: readonly GuideStep[];
    /** What Ori does instead. Null when she cannot. */
    tell: "photo" | { creates: boolean; example: GuideText | null; start: TranslatableKey } | null;
    title: TranslatableKey;
}

const step = (key: TranslatableKey, labels?: GuideStep["labels"]): GuideStep => ({ key, labels });

const tap = (item: TranslatableKey) => step("guide.step.tap", { item });

const tapAdd = step("guide.step.add", { tab: "nav.tab.log" });

const more = (item: TranslatableKey) => [tapAdd, tap("log.add.more"), tap(item)];

const inSettings = (item: TranslatableKey) => step("guide.step.settings", { item, tab: "nav.tab.runway" });

/** The account row shows the person's name, so the step says where it is instead of what it reads. */
const inAccount = step("guide.step.settingsAccount", { tab: "nav.tab.runway" });

const addToAccounts = (item: TranslatableKey) =>
    step("guide.step.balances", { item, tab: "nav.tab.balances", view: "balances.view.accounts" });

const ACCOUNTS = { href: BALANCES_ACCOUNTS, place: "nav.tab.balances" } as const;
const LOG = { href: "/", place: "nav.tab.log" } as const;

const tells = (example: TranslatableKey, start: TranslatableKey, creates = false) => ({
    creates,
    example: { key: example },
    start,
});

const saveAccount = ({ android }: GuideContext) => tap(android ? "common.save" : "accounts.addAccount");

const TRANSFER = { href: "/transactions/transfers/create", place: "transfers.title" } as const;

/** Moving money takes two accounts, so with fewer the way there is another one. */
const SECOND_ACCOUNT: Omit<OriGuide, "title"> = {
    note: "guide.transfer.needsTwo",
    open: ACCOUNTS,
    steps: [],
    tell: { creates: true, example: null, start: "guide.start.account" },
};

const PLAN_LABEL = {
    free: "settings.freePlan.cta",
    pro: "settings.proPlan.pro",
    unknown: "settings.panel.plan",
} as const satisfies Record<GuideContext["plan"], TranslatableKey>;

const GUIDES: Record<GuideTopic, (context: GuideContext) => Omit<OriGuide, "title">> = {
    account: (context) => ({
        open: ACCOUNTS,
        steps: [
            addToAccounts(context.banks ? "accounts.add.manual" : "accounts.add.account"),
            step("guide.step.account"),
            saveAccount(context),
        ],
        tell: tells("guide.example.account", "guide.start.account", true),
    }),
    autolog: ({ bankAlerts }) => ({
        open: { href: "/settings/integrations", place: "settings.home.automation" },
        steps: [
            inSettings("settings.home.automation"),
            bankAlerts
                ? step("guide.step.autologPick", {
                      bank: "settings.wallet.bankSection",
                      wallet: "nav.settings.wallet",
                  })
                : tap("nav.settings.wallet"),
            step("guide.step.autologFollow"),
        ],
        tell: null,
    }),
    bank: ({ banks }) =>
        banks
            ? {
                  open: ACCOUNTS,
                  steps: [
                      addToAccounts("accounts.add.connectBank"),
                      step("guide.step.bankSignIn"),
                      step("guide.step.bankAccounts"),
                  ],
                  tell: null,
              }
            : {
                  note: "guide.bank.unavailable",
                  open: { href: "/import", place: "settings.controls.import" },
                  steps: [],
                  tell: null,
              },
    budget: () => ({
        open: { href: BALANCES_CATEGORIES, place: "nav.tab.balances" },
        steps: [
            step("guide.step.balances", {
                item: "balances.add.categoryLimit",
                tab: "nav.tab.balances",
                view: "balances.view.categories",
            }),
            step("guide.step.budget"),
        ],
        tell: tells("guide.example.budget", "guide.start.budget", true),
    }),
    category: ({ android }) => ({
        open: { href: "/settings/categories", place: "settings.row.categories" },
        steps: [
            inSettings("settings.section.ledger"),
            tap("settings.row.categories"),
            step("guide.step.category"),
            tap(android ? "common.save" : "categories.addCategory"),
        ],
        tell: tells("guide.example.category", "guide.start.category", true),
    }),
    creditCard: (context) => ({
        open: ACCOUNTS,
        steps: [addToAccounts("debts.add.liability"), step("guide.step.creditCard"), saveAccount(context)],
        tell: tells("guide.example.creditCard", "guide.start.creditCard", true),
    }),
    currency: () => ({
        open: { href: "/settings/currency", place: "settings.row.currency" },
        steps: [inSettings("settings.section.money"), tap("settings.row.currency"), step("guide.step.currency")],
        tell: tells("guide.example.currency", "guide.start.currency"),
    }),
    debt: () => ({
        open: ACCOUNTS,
        steps: [addToAccounts("debts.add.person"), step("guide.step.debtWho"), tap("common.save")],
        tell: tells("guide.example.debt", "guide.start.debt"),
    }),
    deleteEntry: () => ({
        open: LOG,
        steps: [
            step("guide.step.deleteSwipe", { item: "log.row.delete", tab: "nav.tab.log" }),
            step("guide.step.deleteUndo", { item: "common.undo" }),
        ],
        tell: tells("guide.example.delete", "guide.start.delete"),
    }),
    editEntry: () => ({
        open: LOG,
        steps: [
            step("guide.step.editOpen", { tab: "nav.tab.log" }),
            step("guide.step.editChange"),
            tap("transaction.cta.save"),
        ],
        tell: tells("guide.example.change", "guide.start.change"),
    }),
    exchange: ({ accounts, canExchange }) =>
        accounts.length < 2
            ? SECOND_ACCOUNT
            : {
                  open: canExchange
                      ? {
                            href: { params: { exchange: "1" }, pathname: "/transactions/transfers/create" },
                            place: "log.add.exchange",
                        }
                      : TRANSFER,
                  steps: [
                      ...(canExchange ? more("log.add.exchange") : [tapAdd, tap("transfers.title")]),
                      step("guide.step.exchange"),
                      tap("transfers.save"),
                  ],
                  tell: null,
              },
    expense: () => ({
        open: LOG,
        steps: [tapAdd, tap("common.expense"), step("guide.step.expense"), tap("transaction.cta.add")],
        tell: tells("voice.hint.fallback", "guide.start.expense"),
    }),
    export: () => ({
        open: { href: "/settings/export", place: "settings.controls.export" },
        steps: [
            inSettings("settings.section.data"),
            tap("settings.controls.export"),
            step("guide.step.exportPick", { archive: "settings.export.archiveAction", csv: "settings.export.action" }),
        ],
        tell: null,
    }),
    goal: () => ({
        open: ACCOUNTS,
        steps: [addToAccounts("goals.add"), step("guide.step.goal"), tap("goals.sheet.commit")],
        tell: tells("guide.example.goal", "guide.start.goal", true),
    }),
    hideAmounts: () => ({
        open: LOG,
        steps: [step("guide.step.hideAmounts", { tab: "nav.tab.log" }), step("guide.step.hideAmountsBack")],
        tell: tells("guide.example.hideAmounts", "guide.example.hideAmounts"),
    }),
    import: () => ({
        open: { href: "/import", place: "settings.controls.import" },
        steps: [
            inSettings("settings.section.data"),
            tap("settings.controls.import"),
            step("guide.step.importPick"),
            step("guide.step.importCheck"),
        ],
        tell: null,
    }),
    income: () => ({
        open: LOG,
        steps: [tapAdd, tap("common.income"), step("guide.step.expense"), tap("transaction.cta.add")],
        tell: tells("voice.examples.income", "guide.start.income"),
    }),
    installments: () => ({
        open: { href: "/installments/new", place: "accounts.add.installments" },
        steps: [
            ...more("accounts.add.installments"),
            step("guide.step.installmentsWhere"),
            step("guide.step.installmentsPlan", { item: "common.save" }),
        ],
        tell: null,
    }),
    loan: () => ({
        open: ACCOUNTS,
        steps: [
            addToAccounts("debts.add.liability"),
            step("guide.step.loan", { loan: "loans.segment.loan", next: "common.continue" }),
            step("guide.step.loanTerms", { item: "loans.action.create" }),
        ],
        tell: null,
    }),
    owe: () => ({
        open: ACCOUNTS,
        steps: [addToAccounts("debts.add.owe"), step("guide.step.oweWho"), tap("common.save")],
        tell: tells("guide.example.owe", "guide.start.owe"),
    }),
    payday: () => ({
        open: { href: "/payday", place: "payday.title" },
        steps: [
            step("guide.step.paydayOpen", { tab: "nav.tab.runway" }),
            step("guide.step.payday"),
            tap("payday.save"),
        ],
        tell: tells("guide.example.payday", "guide.start.payday"),
    }),
    plan: ({ plan }) => ({
        open: { href: paywallHref("settings"), place: "settings.panel.plan" },
        steps: [inAccount, tap(PLAN_LABEL[plan]), step("guide.step.plan")],
        tell: null,
    }),
    receipt: () => ({
        open: LOG,
        steps: [
            tapAdd,
            tap("log.add.receipt"),
            step("guide.step.receiptPhoto"),
            step("guide.step.receiptCheck", { item: "receipt.action.save" }),
        ],
        tell: "photo",
    }),
    recurring: () => ({
        open: LOG,
        steps: [
            tapAdd,
            tap("common.expense"),
            step("guide.step.recurring", { item: "transaction.sentence.add.repeat" }),
            tap("transaction.cta.addSubscription"),
        ],
        tell: tells("guide.example.recurring", "guide.start.recurring"),
    }),
    reminders: () => ({
        open: { href: "/settings/notifications", place: "settings.row.notifications" },
        steps: [
            inSettings("settings.row.notifications"),
            step("guide.step.remindersOn", { item: "settings.notifications.toggle" }),
        ],
        tell: tells("guide.example.reminders", "guide.example.reminders"),
    }),
    sync: () => ({
        open: { href: "/settings/sync", place: "settings.row.sync" },
        steps: [
            inAccount,
            tap("settings.row.sync"),
            step("guide.step.syncOn", { item: "settings.sync.toggle" }),
            step("guide.step.syncOthers"),
        ],
        tell: null,
    }),
    theme: () => ({
        open: { href: "/settings/appearance", place: "settings.section.appearance" },
        steps: [
            inSettings("settings.section.appearance"),
            step("guide.step.themePick", {
                dark: "settings.colorScheme.dark",
                light: "settings.colorScheme.light",
                section: "settings.section.appearance",
                system: "settings.colorScheme.system",
            }),
        ],
        tell: tells("guide.example.theme", "guide.example.theme"),
    }),
    transfer: ({ accounts: [from, to] }) =>
        from === undefined || to === undefined
            ? SECOND_ACCOUNT
            : {
                  open: TRANSFER,
                  steps: [tapAdd, tap("transfers.title"), step("guide.step.transfer"), tap("transfers.save")],
                  tell: {
                      creates: false,
                      example: { key: "voice.examples.transfer", params: { from: from.name, to: to.name } },
                      start: "guide.start.transfer",
                  },
              },
    undelete: () => ({
        open: { href: "/settings/deleted", place: "settings.row.deleted" },
        steps: [
            inSettings("settings.section.data"),
            tap("settings.row.deleted"),
            step("guide.step.undelete", { item: "settings.deleted.restore" }),
        ],
        tell: null,
    }),
    widgets: () => ({
        open: null,
        steps: [step("guide.step.widgetsAdd"), step("guide.step.widgetsFind")],
        tell: null,
    }),
};

/** What to show for a "how do I". */
export type GuideAnswer = { guide: OriGuide; kind: "steps" } | { href: Href; kind: "closest" };

/** The closest screen when nobody wrote steps. Null when this build knows neither: a newer server can name others. */
export function readGuide({ screen, topic }: Guide, context: GuideContext): GuideAnswer | null {
    if (topic !== null && topic in GUIDES) {
        return { guide: { ...GUIDES[topic](context), title: `guide.title.${topic}` }, kind: "steps" };
    }
    const href = screen === null ? null : openHref({ accountName: null, screen }, context);
    return href === null ? null : { href, kind: "closest" };
}

/** A step cut where the app's own labels start and end, which are read in bold. */
export function stepParts({ key, labels = {} }: GuideStep, t: TranslateFn): { bold: boolean; text: string }[] {
    const params = Object.fromEntries(Object.entries(labels).map(([name, label]) => [name, `**${t(label)}**`]));
    return t(key, params)
        .split("**")
        .map((text, index) => ({ bold: index % 2 === 1, text }))
        .filter(({ text }) => text !== "");
}
