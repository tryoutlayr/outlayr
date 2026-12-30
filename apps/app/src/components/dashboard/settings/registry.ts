"use client";

import { zoneCity } from "@outlayr/money/zone-choices";
import { readTheme, subscribeTheme } from "@outlayr/shared/theme";
import { useQuery } from "@tanstack/react-query";
import { useMatch } from "@tanstack/react-router";
import { useContext, useSyncExternalStore } from "react";
import { useIntlayer } from "react-intlayer";

import { bankEmailQuery, limitsQuery, planQuery, referralsQuery } from "@/lib/account-state";
import { LedgerSettingsContext, metaFlag, useMeta } from "@/lib/ledger-settings";
import { productNewsQuery } from "@/lib/product-news";
import { INITIAL_SYNC, readSync, subscribeSync } from "@/lib/sync-status";
import type { SyncStatus } from "@/lib/sync-status";

import type { ABOUT_TABS } from "./about/tabs";
import type { DATA_TABS } from "./data/tabs";
import { SECTION_IDS, SECTION_META } from "./directory";
import type { SectionId, SettingsPath } from "./directory";
import { bankSyncVisible, cancelVisible, paymentsVisible } from "./plan-visibility";

interface TabSearch {
    tab: (typeof ABOUT_TABS)[number] | (typeof DATA_TABS)[number];
}

export interface SearchAccess {
    pro: boolean;
}

export interface SearchDestination {
    aliases: readonly string[];
    id: string;
    kind: "section";
    label: string;
    route: SettingsPath;
    search?: TabSearch;
    section: SectionId;
    value?: string;
    visible?: (access: SearchAccess) => boolean;
}

export interface SearchField {
    aliases: readonly string[];
    id: string;
    kind: "field";
    label: string;
    route: SettingsPath;
    search?: TabSearch;
    section: SectionId;
    value?: string;
    visible?: (access: SearchAccess) => boolean;
}

export type SearchEntry = SearchDestination | SearchField;

export const SETTING_FIELD_IDS = {
    accountDelete: "account.delete",
    accountEmail: "account.email",
    accountMethods: "account.methods",
    accountName: "account.name",
    accountSessions: "account.sessions",
    currencyAccounts: "currency.accounts",
    currencyConvert: "currency.convert",
    currencyFavorites: "currency.favorites",
    currencyMain: "currency.main",
    currencySwap: "currency.swap",
    emailAddress: "email.address",
    emailAlwaysSent: "email.alwaysSent",
    emailProductNews: "email.productNews",
    inviteCode: "invite.code",
    inviteFriends: "invite.friends",
    inviteLink: "invite.link",
    inviteRedeem: "invite.redeem",
    notificationsBrowser: "notifications.browser",
    notificationsCustom: "notifications.custom",
    notificationsDaily: "notifications.daily",
    notificationsEvening: "notifications.evening",
    notificationsMorning: "notifications.morning",
    notificationsTime: "notifications.time",
    planBankSync: "plan.bankSync",
    planBilling: "plan.billing",
    planCancel: "plan.cancel",
    planPayments: "plan.payments",
    planRestore: "plan.restore",
    planUsage: "plan.usage",
    preferencesAnalytics: "preferences.analytics",
    preferencesHelp: "preferences.help",
    preferencesInstallmentsByMonth: "preferences.installmentsByMonth",
    preferencesLanguage: "preferences.language",
    preferencesSendToAi: "preferences.sendToAi",
    preferencesSmartFill: "preferences.smartFill",
    preferencesSuggest: "preferences.suggest",
    preferencesUpcomingShow: "preferences.upcomingShow",
    preferencesUpcomingSoon: "preferences.upcomingSoon",
    profileName: "profile.name",
    timeHomeTimeZone: "time.homeTimeZone",
    timeMonth: "time.month",
    timeWeek: "time.week",
    webhooksAdd: "connections.webhooks.add",
} as const;

const SECTION_ALIASES: Partial<Record<SectionId, readonly string[]>> = {
    about: ["about", "info", "version"],
    account: ["account", "sign in", "sessions", "password"],
    categories: ["categories", "category", "budget categories"],
    connections: ["connections", "agents", "banks", "bank sync", "webhooks"],
    currency: ["currency", "money format", "native currency"],
    data: ["data", "export", "import", "backup", "erase", "delete data"],
    email: ["email", "email address"],
    invite: ["invite", "referral", "rewards"],
    notifications: ["notifications", "reminders", "push"],
    plan: ["plan", "billing", "subscription", "pro", "upgrade"],
    preferences: ["preferences", "appearance", "theme", "language", "privacy"],
    profile: ["profile", "members", "ledger profile"],
    sync: ["sync", "backup", "replication"],
    time: ["time", "week", "month", "clock", "time zone"],
    usage: ["usage", "limits", "captures", "refills"],
};

export const normalizeSearch = (value: string) =>
    value
        .normalize("NFD")
        .replaceAll(/[\u0300-\u036F]/gu, "")
        .toLocaleLowerCase()
        .trim();

export const matchesSearch = (query: string, label: string, aliases: readonly string[]) => {
    const needle = normalizeSearch(query);
    if (needle === "") {
        return true;
    }
    return [label, ...aliases].some((text) => normalizeSearch(text).includes(needle));
};

const field = (
    id: string,
    section: SectionId,
    label: string,
    aliases: readonly string[],
    extra?: {
        route?: SettingsPath;
        search?: TabSearch;
        value?: string;
        visible?: (access: SearchAccess) => boolean;
    }
): SearchField => ({
    aliases,
    id,
    kind: "field",
    label,
    route: extra?.route ?? SECTION_META[section].to,
    search: extra?.search,
    section,
    value: extra?.value,
    visible: extra?.visible,
});

export function useSettingsRegistry() {
    const settingsCopy = useIntlayer("dashboard-settings");
    const about = useIntlayer("dashboard-about");
    const banks = useIntlayer("dashboard-banks");
    const connections = useIntlayer("dashboard-connections");
    const bankEmails = useIntlayer("dashboard-bank-emails");
    const webhooks = useIntlayer("dashboard-webhooks");
    const syncCopy = useIntlayer("dashboard-sync");
    const data = useIntlayer("dashboard-data");
    const plan = useIntlayer("plan");
    const categories = useIntlayer("dashboard-categories");
    const notifications = useIntlayer("dashboard-notifications");
    const email = useIntlayer("dashboard-email");
    const profiles = useIntlayer("profiles");
    const invite = useIntlayer("dashboard-invite");
    const settings = useContext(LedgerSettingsContext);
    const theme = useSyncExternalStore(subscribeTheme, readTheme, () => "system" as const);
    const sync = useSyncExternalStore(subscribeSync, readSync, () => INITIAL_SYNC);
    const { data: limits } = useQuery(limitsQuery);
    const { data: productNews } = useQuery(productNewsQuery);
    const { data: held } = useQuery({ ...planQuery, enabled: false });
    const { data: referrals } = useQuery({ ...referralsQuery, enabled: false });
    const { data: bankEmailSetup } = useQuery(bankEmailQuery);
    const showUpcoming = metaFlag(useMeta(), "showUpcoming", true);
    const personal = useMatch({ from: "/_account/_app", select: (match) => !match.loaderData?.profileId });
    const hasBankEmails = bankEmailSetup !== undefined && bankEmailSetup.kind !== "unavailable";
    const renewing = held?.state === "renews" && held.store === "stripe";
    const { currency } = settings;
    const syncLabels: Record<SyncStatus, string> = {
        failed: syncCopy.failed.value,
        syncing: syncCopy.syncing.value,
        upToDate: syncCopy.on.value,
    };
    const syncLabel = syncLabels[sync.status];
    const sectionHint = (id: SectionId): string | undefined => {
        if (id === "currency") {
            return currency;
        }
        if (id === "sync") {
            return syncLabel;
        }
        if (id === "time") {
            return `${settingsCopy.time.week.value} · ${settingsCopy.time.month.value}`;
        }
        if (id === "plan" && limits !== undefined && limits !== null) {
            return limits.pro ? settingsCopy.usage.pro.value : settingsCopy.usage.free.value;
        }
        return undefined;
    };
    const destinations: SearchDestination[] = [
        ...SECTION_IDS.map((id) => ({
            aliases: SECTION_ALIASES[id] ?? [id],
            id: `section.${id}`,
            kind: "section" as const,
            label: settingsCopy.sections[id].value,
            route: SECTION_META[id].to,
            section: id,
            value: sectionHint(id),
        })),
        {
            aliases: ["bank emails", "email import", "email alerts", "forward email", "gmail", "outlook"],
            id: "nested.bankEmails",
            kind: "section",
            label: bankEmails.row.title.value,
            route: "/settings/connections/bank-emails",
            section: "connections",
            visible: () => hasBankEmails,
        },
        {
            aliases: ["webhooks", "hooks", "receive and send entries", "inbound", "outbound"],
            id: "nested.webhooks",
            kind: "section",
            label: webhooks.webhooks.value,
            route: "/settings/connections/webhooks",
            section: "connections",
        },
        {
            aliases: ["restore", "restore archive", "backup", "import archive"],
            id: "nested.restore",
            kind: "section",
            label: data.tabs.restore.value,
            route: "/settings/data",
            search: { tab: "restore" },
            section: "data",
        },
        {
            aliases: ["licenses", "licences", "open source", "packages"],
            id: "nested.licenses",
            kind: "section",
            label: about.tabLicenses.value,
            route: "/settings/about",
            search: { tab: "licenses" },
            section: "about",
        },
        {
            aliases: ["feature lab", "labs", "experiments", "flags"],
            id: "nested.lab",
            kind: "section",
            label: about.featureLab.value,
            route: "/settings/about",
            search: { tab: "lab" },
            section: "about",
        },
    ];
    const fields: SearchField[] = [
        field("profile.name", "profile", profiles.name.value, ["profile name", "your name"]),
        field("account.name", "account", settingsCopy.account.name.value, ["account name", "name"]),
        field("account.email", "account", settingsCopy.account.email.value, ["email address", "change email"]),
        field("account.methods", "account", settingsCopy.account.methods.value, [
            "sign-in methods",
            "password",
            "google",
            "apple",
            "linked accounts",
        ]),
        field("account.sessions", "account", settingsCopy.account.sessions.value, [
            "sessions",
            "devices",
            "sign out other devices",
        ]),
        field("account.delete", "account", settingsCopy.account.deleteAccount.value, [
            "delete account",
            "close account",
        ]),
        field("invite.link", "invite", invite.yourLink.value, ["invite link", "referral link", "share invite"]),
        field("invite.code", "invite", invite.yourCode.value, ["invite code", "referral code"]),
        field("invite.redeem", "invite", invite.enter.value, ["enter invite", "redeem code", "invite code entry"], {
            visible: () => referrals?.canRedeem === true,
        }),
        field("invite.friends", "invite", invite.friends.value, ["invited friends", "referrals"]),
        field("about.licenses", "about", about.tabLicenses.value, ["licenses", "open source", "packages"], {
            search: { tab: "licenses" },
        }),
        field("about.featureLab", "about", about.featureLab.value, ["feature lab", "labs", "experiments"], {
            search: { tab: "lab" },
        }),
        field("about.share", "about", about.share.value, ["share outlayr", "share app"]),
        field("about.followX", "about", about.followX.value, ["twitter", "x", "follow"]),
        field("about.version", "about", about.versionColumn.value, ["version", "app version"]),
        field("about.license", "about", about.licence.value, ["license", "licence", "gpl"]),
        field("about.lab.confetti", "about", settingsCopy.lab.confetti.value, ["celebrate expenses", "confetti"], {
            search: { tab: "lab" },
        }),
        field("about.lab.budgetRows", "about", settingsCopy.lab.budgetRows.value, ["budget rows"], {
            search: { tab: "lab" },
        }),
        field("about.lab.lineGraph", "about", settingsCopy.lab.lineGraph.value, ["show line graph", "line graph"], {
            search: { tab: "lab" },
        }),
        field("about.lab.swapTime", "about", settingsCopy.lab.swapTime.value, ["swap time label"], {
            search: { tab: "lab" },
        }),
        field("preferences.showCents", "preferences", settingsCopy.money.showCents.value, [
            "cents",
            "decimals",
            "decimal places",
            "show cents",
        ]),
        field("preferences.incomeTracking", "preferences", settingsCopy.money.incomeTracking.value, [
            "income tracking",
            "track income",
        ]),
        field("preferences.installmentsByMonth", "preferences", settingsCopy.money.installmentsByMonth.value, [
            "installments",
            "months",
            "due date",
            "budgets",
        ]),
        field(
            "preferences.theme",
            "preferences",
            settingsCopy.appearance.theme.value,
            ["theme", "dark mode", "light mode", "appearance", "system"],
            { value: settingsCopy.appearance[theme].value }
        ),
        field(
            "preferences.accent",
            "preferences",
            settingsCopy.appearance.accent.value,
            ["accent", "accent color", "colour"],
            { value: settingsCopy.appearance.accents[settings.accent.key].value }
        ),
        field("preferences.animatedCharts", "preferences", settingsCopy.appearance.animatedCharts.value, [
            "animated charts",
            "animations",
            "chart motion",
        ]),
        field("preferences.language", "preferences", settingsCopy.language.value, ["language", "locale", "idioma"]),
        field("preferences.upcomingShow", "preferences", settingsCopy.upcoming.show.value, [
            "upcoming entries",
            "show on the log",
            "scheduled",
        ]),
        field(
            "preferences.upcomingSoon",
            "preferences",
            settingsCopy.upcoming.soon.value,
            ["next 14 days", "fortnight", "upcoming range"],
            { visible: () => showUpcoming }
        ),
        field("preferences.analytics", "preferences", settingsCopy.privacy.analytics.value, [
            "analytics",
            "share analytics",
            "privacy",
        ]),
        field("preferences.smartFill", "preferences", settingsCopy.privacy.smartFill.value, [
            "smart fill",
            "merchant names",
            "ai enrichment",
        ]),
        field("preferences.sendToAi", "preferences", settingsCopy.privacy.sendToAi.value, [
            "send to ai",
            "ai providers",
            "consent",
        ]),
        field("preferences.help", "preferences", settingsCopy.help.contact.value, ["contact support", "help"]),
        field("preferences.suggest", "preferences", about.suggest.value, [
            "suggest a feature",
            "feedback",
            "feature request",
        ]),
        field("time.week", "time", settingsCopy.time.week.value, ["week start", "first day of week", "week"], {
            value: settings.firstWeekday === 2 ? settingsCopy.time.monday.value : settingsCopy.time.sunday.value,
        }),
        field(
            "time.month",
            "time",
            settingsCopy.time.month.value,
            ["month start", "first day of month", "month start day"],
            {
                value: settingsCopy.time.day({ day: String(settings.firstDayOfMonth) }).value,
            }
        ),
        field("time.clock", "time", settingsCopy.time.clock.value, ["clock", "12 hour", "24 hour", "time format"], {
            value: settings.use24HourClock
                ? settingsCopy.time.twentyFourHour.value
                : settingsCopy.time.twelveHour.value,
        }),
        field(
            "time.homeTimeZone",
            "time",
            settingsCopy.time.homeTimeZone.value,
            ["home time zone", "time zone", "timezone"],
            {
                value: settings.timeZone === null ? settingsCopy.time.notSet.value : zoneCity(settings.timeZone),
            }
        ),
        field(
            "currency.main",
            "currency",
            settingsCopy.currency.main.value,
            ["native currency", "currency", "base currency", "currency search"],
            { value: settings.currency }
        ),
        field("currency.accounts", "currency", settingsCopy.currency.byCurrency.value, [
            "accounts by currency",
            "account balances",
            "converted total",
        ]),
        field("currency.favorites", "currency", settingsCopy.currency.favourites.value, [
            "favorites",
            "favourites",
            "favorite currencies",
            "starred currencies",
        ]),
        field("currency.convert", "currency", settingsCopy.currency.convert.value, [
            "convert",
            "converter",
            "exchange",
            "exchange rate",
        ]),
        field("currency.swap", "currency", settingsCopy.currency.convertSwap.value, ["swap", "reverse currencies"]),
        field("notifications.browser", "notifications", notifications.browser.value, [
            "browser notifications",
            "permission",
            "blocked",
            "allowed",
            "push",
        ]),
        field("notifications.daily", "notifications", notifications.daily.value, [
            "daily reminder",
            "reminder",
            "notifications",
            notifications.morning.value,
            notifications.evening.value,
            notifications.custom.value,
            notifications.time.value,
        ]),
        field("email.address", "email", email.address.value, ["email address", "change email"]),
        field("email.alwaysSent", "email", email.alwaysSent.value, ["always sent", "emails sent"]),
        field(
            "email.productNews",
            "email",
            email.productNews.value,
            ["product news", "news and tips", "newsletter", "marketing emails", "unsubscribe"],
            {
                visible: () => productNews?.available === true && productNews.email !== null,
            }
        ),
        field("categories.new", "categories", categories.newCategory.value, ["new category", "add category"]),
        field("categories.suggestions", "categories", categories.suggestions.value, [
            "suggestions",
            "suggested categories",
        ]),
        field("categories.reorder", "categories", categories.reorder.value, ["reorder", "reorder categories", "order"]),
        field("categories.expense", "categories", categories.expense.value, ["expense categories"]),
        field("categories.income", "categories", categories.income.value, ["income categories"]),
        field("categories.entries", "categories", categories.entries.value, ["category entries", "entries"]),
        field("categories.spent", "categories", categories.spent.value, ["spent"]),
        field("connections.connect", "connections", connections.connect.value, [
            "connect agent",
            "mcp",
            "agent",
            "server",
        ]),
        field("connections.agents", "connections", connections.agents.value, ["agents", "connected agents", "access"]),
        field("connections.banks", "connections", banks.banks.value, [
            "bank sync",
            "banks",
            "bank",
            "sign in again",
            "reauthentication",
        ]),
        field("connections.bankEmails", "connections", bankEmails.row.section.value, ["bank emails", "email import"], {
            visible: () => hasBankEmails,
        }),
        field("connections.webhooks", "connections", webhooks.webhooks.value, ["webhooks", "receive and send entries"]),
        field("connections.webhooks.receive", "connections", webhooks.receive.value, ["receive webhooks"], {
            route: "/settings/connections/webhooks",
            visible: ({ pro }) => pro,
        }),
        field("connections.webhooks.send", "connections", webhooks.send.value, ["send webhooks", "endpoints"], {
            route: "/settings/connections/webhooks",
            visible: ({ pro }) => pro,
        }),
        field("connections.webhooks.add", "connections", webhooks.addAddress.value, ["add address", "endpoint"], {
            route: "/settings/connections/webhooks",
            visible: ({ pro }) => pro,
        }),
        field("connections.webhooks.token", "connections", webhooks.token.value, ["inbound token", "webhook token"], {
            route: "/settings/connections/webhooks",
            visible: ({ pro }) => pro,
        }),
        field("sync.now", "sync", syncCopy.syncNow.value, ["sync now", "force sync", "resume sync"]),
        field("sync.status", "sync", syncCopy.status.value, ["sync status", "sync"]),
        field("sync.lastSynced", "sync", syncCopy.lastSynced.value, ["last synced", "last sync"]),
        field("sync.waiting", "sync", syncCopy.waiting.value, ["waiting to sync", "pending changes"]),
        field("sync.replication", "sync", syncCopy.replication.value, ["replication", "sync progress"]),
        field("sync.staysOnPhone", "sync", syncCopy.local.title.value, ["stays on this phone", "local only"]),
        field("sync.whatSyncs", "sync", syncCopy.synced.title.value, ["what syncs", "synced data"]),
        field("data.export", "data", data.tabs.export.value, ["export", "download data", "csv"], {
            search: { tab: "export" },
        }),
        field("data.restore", "data", data.tabs.restore.value, ["restore", "backup", "import archive"], {
            search: { tab: "restore" },
        }),
        field("data.deleted", "data", data.tabs.deleted.value, ["recently deleted", "trash", "restore deleted"], {
            search: { tab: "deleted" },
        }),
        field("data.erase", "data", data.tabs.erase.value, ["erase", "delete data", "wipe"], {
            search: { tab: "erase" },
        }),
        field("data.format", "data", data.export.format.value, ["format", "csv", "archive"], {
            search: { tab: "export" },
        }),
        field("data.range", "data", data.export.range.value, ["all time", "custom range", "from", "to"], {
            search: { tab: "export" },
        }),
        field(
            "data.restoreEverything",
            "data",
            data.restore.title.value,
            ["restore everything", "choose file", "replace ledger"],
            { search: { tab: "restore" } }
        ),
        field("data.restoreChoose", "data", data.restore.choose.value, ["choose file", "archive file"], {
            search: { tab: "restore" },
        }),
        field("plan.billing", "plan", plan.manageBilling.value, ["manage billing", "billing", "payments"], {
            visible: () => renewing,
        }),
        field("plan.cancel", "plan", plan.cancelSubscription.value, ["cancel subscription", "cancel plan"], {
            visible: () => !!held && cancelVisible(held),
        }),
        field("plan.bankSync", "plan", plan.bankSync.title.value, ["bank sync", "banking"], {
            visible: () => !!held && bankSyncVisible(held),
        }),
        field("plan.payments", "plan", plan.payments.value, ["payments", "billing history", "payment history"], {
            visible: () => !!held && paymentsVisible(held),
        }),
        field("plan.restore", "plan", plan.restore.value, ["restore purchases", "restore purchase"], {
            visible: () =>
                !held ||
                held.state === "none" ||
                (paymentsVisible(held) &&
                    (held.payments.length === 0 || held.state === "renews" || held.state === "trial")),
        }),
        field("plan.usage", "plan", plan.use.title.value, ["personal usage", "usage"], { visible: () => personal }),
        field("usage.captures", "usage", settingsCopy.usage.capturesLeft.value, [
            "automatic entries",
            "auto-log",
            "captures",
        ]),
        field("usage.resets", "usage", settingsCopy.usage.resets.value, ["refills", "reset"]),
        field("usage.friends", "usage", settingsCopy.usage.friends.value, ["months from friends", "friends"]),
        field("usage.thisHour", "usage", settingsCopy.usage.thisHour.value, ["this hour", "hourly limit"]),
        field("usage.limits", "usage", settingsCopy.usage.yourLimits.value, ["your limits", "limits"]),
    ];
    const access: SearchAccess = { pro: limits?.pro === true };
    const allowed = (entry: SearchEntry) => entry.visible === undefined || entry.visible(access);
    return { destinations: destinations.filter(allowed), fields: fields.filter(allowed) };
}
