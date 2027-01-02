import type { Href } from "expo-router";
import { Platform } from "react-native";

import type { SettingsIconName } from "@/components/settings/settings-icons";
import { ORI_CHATS_FROM_SETTINGS } from "@/domain/ori-open";
import { paywallHref } from "@/domain/paywall-trigger";
import { matchSettings } from "@/domain/settings-search";
import type { TranslationKey } from "@/i18n/catalog";
import type { TranslateFn } from "@/i18n/context";
import { alternateIconsSupported } from "@/lib/app-icon";
import { hasSystemLanguageSettings } from "@/lib/language-settings";

type RowPage =
    | "/settings/appearance"
    | "/settings/data"
    | "/settings/help"
    | "/settings/integrations"
    | "/settings/log"
    | "/settings/money"
    | "/settings/notifications"
    | "/settings/privacy";

interface SettingsSearchEntryFields {
    id: string;
    title: TranslationKey;
    icon: SettingsIconName;
    /** The area the result groups under. */
    section: TranslationKey;
    /** Page names between the area and the row, shown as the result's breadcrumb. */
    trail?: readonly TranslationKey[];
    keywords?: TranslationKey;
    /** With `row`, the page scrolls to its `RowAnchor` with this id. */
    target: { page: Href } | { page: RowPage; row: true };
    /** Rows this device hides. */
    available?: boolean;
    /** Rows hidden until this phone has a session on the server, a guest's included. */
    needsSession?: boolean;
}

export const SETTINGS_SEARCH_INDEX = [
    {
        id: "account",
        title: "settings.account.rowTitle",
        icon: "UserCircle",
        section: "nav.settings.account",
        keywords: "settings.search.keywords.account",
        target: { page: "/settings/account" },
    },
    {
        id: "plan",
        title: "settings.proPlan.title",
        icon: "CreditCard",
        section: "nav.settings.account",
        target: { page: paywallHref("settings") },
    },
    {
        id: "sync",
        title: "settings.row.sync",
        icon: "ComputerPhoneSync",
        section: "nav.settings.account",
        target: { page: "/settings/sync" },
    },
    {
        id: "ledgerArea",
        title: "settings.section.ledger",
        icon: "Wallet01",
        section: "settings.section.ledger",
        target: { page: "/settings/log" },
    },
    {
        id: "incomeTracking",
        title: "settings.row.incomeTracking",
        icon: "Banknote",
        section: "settings.section.ledger",
        keywords: "settings.search.keywords.incomeTracking",
        target: { page: "/settings/log", row: true },
    },
    {
        id: "installmentsByMonth",
        title: "settings.row.installmentsByMonth",
        icon: "Calendar03",
        section: "settings.section.ledger",
        target: { page: "/settings/log", row: true },
    },
    {
        id: "accounts",
        title: "settings.row.accounts",
        icon: "CreditCard",
        section: "settings.section.ledger",
        target: { page: "/settings/log", row: true },
    },
    {
        id: "categories",
        title: "settings.row.categories",
        icon: "SaleTag01",
        section: "settings.section.ledger",
        keywords: "settings.search.keywords.categories",
        target: { page: "/settings/categories" },
    },
    {
        id: "timeFrames",
        title: "settings.row.timeFrames",
        icon: "Calendar01",
        section: "settings.section.ledger",
        keywords: "settings.search.keywords.timeFrames",
        target: { page: "/settings/time" },
    },
    {
        id: "timeFramesZone",
        title: "settings.time.zoneSection",
        icon: "Globe",
        section: "settings.section.ledger",
        keywords: "settings.search.keywords.homeZone",
        trail: ["settings.row.timeFrames"],
        target: { page: "/settings/time" },
    },
    {
        id: "timeFramesWeek",
        title: "settings.time.week",
        icon: "Calendar01",
        section: "settings.section.ledger",
        trail: ["settings.row.timeFrames"],
        target: { page: "/settings/time" },
    },
    {
        id: "timeFramesMonth",
        title: "settings.time.month",
        icon: "Calendar03",
        section: "settings.section.ledger",
        trail: ["settings.row.timeFrames"],
        target: { page: "/settings/time" },
    },
    {
        id: "timeFramesClock",
        title: "clock.section",
        icon: "Clock01",
        section: "settings.section.ledger",
        trail: ["settings.row.timeFrames"],
        target: { page: "/settings/time" },
    },
    {
        id: "upcoming",
        title: "settings.row.upcoming",
        icon: "Clock01",
        section: "settings.section.ledger",
        keywords: "settings.search.keywords.upcoming",
        target: { page: "/settings/upcoming" },
    },
    {
        id: "upcomingAlert",
        title: "settings.upcoming.alertToggle",
        icon: "Bell",
        section: "settings.section.ledger",
        trail: ["settings.row.upcoming"],
        keywords: "settings.search.keywords.upcomingAlert",
        target: { page: "/settings/upcoming" },
    },
    {
        id: "upcomingDisplay",
        title: "settings.upcoming.displayOnLog",
        icon: "Sunrise",
        section: "settings.section.ledger",
        trail: ["settings.row.upcoming"],
        target: { page: "/settings/upcoming" },
    },
    {
        id: "upcomingLimit",
        title: "settings.upcoming.limitToSoon",
        icon: "CalendarClock",
        section: "settings.section.ledger",
        trail: ["settings.row.upcoming"],
        target: { page: "/settings/upcoming" },
    },
    {
        id: "moneyArea",
        title: "settings.section.money",
        icon: "Coins01",
        section: "settings.section.money",
        target: { page: "/settings/money" },
    },
    {
        id: "currency",
        title: "settings.row.currency",
        icon: "Coins01",
        section: "settings.section.money",
        keywords: "settings.search.keywords.currency",
        target: { page: "/settings/currency" },
    },
    {
        id: "goal",
        title: "settings.money.goal",
        icon: "Target02",
        section: "settings.section.money",
        target: { page: "/settings/money", row: true },
    },
    {
        id: "numberEntry",
        title: "settings.row.numberEntry",
        icon: "Calculator01",
        section: "settings.section.money",
        keywords: "settings.search.keywords.numberEntry",
        target: { page: "/settings/money", row: true },
    },
    {
        id: "displayCents",
        title: "settings.row.displayCents",
        icon: "BadgeCent",
        section: "settings.section.money",
        keywords: "settings.search.keywords.displayCents",
        target: { page: "/settings/money", row: true },
    },
    {
        id: "integrations",
        title: "settings.home.automation",
        icon: "Plug",
        section: "settings.home.automation",
        keywords: "settings.search.keywords.integrations",
        target: { page: "/settings/integrations" },
    },
    {
        id: "smartFill",
        title: "settings.smartFill.title",
        icon: "WandSparkles",
        section: "settings.home.automation",
        keywords: "settings.search.keywords.smartFill",
        target: { page: "/settings/integrations", row: true },
    },
    {
        id: "oriChats",
        title: "settings.row.oriChats",
        icon: "BubbleChat",
        section: "settings.home.automation",
        keywords: "settings.search.keywords.sendToAi",
        target: { page: ORI_CHATS_FROM_SETTINGS },
        needsSession: true,
    },
    {
        id: "colorScheme",
        title: "settings.section.appearance",
        icon: "Moon02",
        section: "settings.section.appearance",
        keywords: "settings.search.keywords.colorScheme",
        target: { page: "/settings/appearance", row: true },
    },
    {
        id: "accent",
        title: "settings.row.theme",
        icon: "SwatchBook",
        section: "settings.section.appearance",
        keywords: "settings.search.keywords.accent",
        target: { page: "/settings/appearance", row: true },
    },
    {
        id: "appIcon",
        title: "settings.row.appIcon",
        icon: "Smartphone",
        section: "settings.section.appearance",
        keywords: "settings.search.keywords.appIcon",
        target: { page: "/settings/app-icon" },
        available: alternateIconsSupported,
    },
    {
        id: "language",
        title: "settings.row.language",
        icon: "Languages",
        section: "settings.section.appearance",
        keywords: "settings.search.keywords.language",
        target: { page: "/settings/appearance", row: true },
        available: hasSystemLanguageSettings(),
    },
    {
        id: "animatedCharts",
        title: "settings.row.animatedCharts",
        icon: "ChartLine",
        section: "settings.section.appearance",
        target: { page: "/settings/appearance", row: true },
    },
    {
        id: "haptics",
        title: "settings.row.haptics",
        icon: "Vibrate",
        section: "settings.section.appearance",
        keywords: "settings.search.keywords.haptics",
        target: { page: "/settings/appearance", row: true },
    },
    {
        id: "notifications",
        title: "settings.row.notifications",
        icon: "Bell",
        section: "settings.row.notifications",
        keywords: "settings.search.keywords.notifications",
        target: { page: "/settings/notifications" },
    },
    {
        id: "notificationsToggle",
        title: "settings.notifications.toggle",
        icon: "Notification03",
        section: "settings.row.notifications",
        target: { page: "/settings/notifications", row: true },
    },
    {
        id: "notificationsWeekly",
        title: "settings.notifications.weeklyToggle",
        icon: "Calendar03",
        section: "settings.row.notifications",
        target: { page: "/settings/notifications", row: true },
    },
    {
        id: "notificationsSubscription",
        title: "settings.notifications.subscriptionToggle",
        icon: "Repeat",
        section: "settings.row.notifications",
        target: { page: "/settings/notifications", row: true },
    },
    {
        id: "notificationsInstallment",
        title: "settings.notifications.installmentToggle",
        icon: "CreditCard",
        section: "settings.row.notifications",
        target: { page: "/settings/notifications", row: true },
    },
    {
        id: "notificationsProductNews",
        title: "productNews.settings.row",
        icon: "Mail01",
        section: "settings.row.notifications",
        keywords: "productNews.settings.keywords",
        target: { page: "/settings/notifications", row: true },
    },
    {
        id: "privacyArea",
        title: "settings.section.privacy",
        icon: "Shield01",
        section: "settings.section.privacy",
        target: { page: "/settings/privacy" },
    },
    {
        id: "authentication",
        title: Platform.OS === "android" ? "settings.privacy.askFingerprint" : "settings.row.authentication",
        icon: "ScanFace",
        section: "settings.section.privacy",
        keywords: "settings.search.keywords.authentication",
        target: { page: "/settings/privacy", row: true },
    },
    {
        id: "shareAnalytics",
        title: "settings.row.shareAnalytics",
        icon: "ChartBarIncreasing",
        section: "settings.section.privacy",
        keywords: "settings.search.keywords.shareAnalytics",
        target: { page: "/settings/privacy", row: true },
    },
    {
        id: "shareCrashReports",
        title: "settings.row.shareCrashReports",
        icon: "Bug01",
        section: "settings.section.privacy",
        keywords: "settings.search.keywords.shareCrashReports",
        target: { page: "/settings/privacy", row: true },
    },
    {
        id: "sendToAi",
        title: "settings.row.sendToAi",
        icon: "Sparkles",
        section: "settings.section.privacy",
        keywords: "settings.search.keywords.sendToAi",
        target: { page: "/settings/privacy", row: true },
    },
    {
        id: "dataArea",
        title: "settings.section.data",
        icon: "Cloud",
        section: "settings.section.data",
        target: { page: "/settings/data" },
    },
    {
        id: "import",
        title: "settings.controls.import",
        icon: "FileInput",
        section: "settings.section.data",
        keywords: "settings.search.keywords.import",
        target: { page: "/settings/data", row: true },
    },
    {
        id: "export",
        title: "settings.controls.export",
        icon: "FileExport",
        section: "settings.section.data",
        keywords: "settings.search.keywords.export",
        target: { page: "/settings/export" },
    },
    {
        id: "restore",
        title: "settings.controls.restore",
        icon: "ArchiveRestore",
        section: "settings.section.data",
        keywords: "settings.search.keywords.restore",
        target: { page: "/settings/restore" },
    },
    {
        id: "deleted",
        title: "settings.row.deleted",
        icon: "History",
        section: "settings.section.data",
        keywords: "settings.search.keywords.deleted",
        target: { page: "/settings/deleted" },
    },
    {
        id: "erase",
        title: "settings.row.erase",
        icon: "Trash",
        section: "settings.section.data",
        keywords: "settings.search.keywords.erase",
        target: { page: "/settings/erase" },
    },
    {
        id: "helpArea",
        title: "settings.section.help",
        icon: "HelpCircle",
        section: "settings.section.help",
        target: { page: "/settings/help" },
    },
    {
        id: "featureLab",
        title: "settings.row.featureLab",
        icon: "FlaskConical",
        section: "settings.section.help",
        keywords: "settings.search.keywords.featureLab",
        target: { page: "/settings/feature-lab" },
    },
    {
        id: "featureLabConfetti",
        title: "settings.featureLab.confetti",
        icon: "Sparkles",
        section: "settings.section.help",
        trail: ["settings.row.featureLab"],
        target: { page: "/settings/feature-lab" },
    },
    {
        id: "featureLabLineGraph",
        title: "settings.featureLab.lineGraph",
        icon: "ChartLineData01",
        section: "settings.section.help",
        trail: ["settings.row.featureLab"],
        target: { page: "/settings/feature-lab" },
    },
    {
        id: "featureLabBudgetRows",
        title: "settings.featureLab.budgetRows",
        icon: "LayoutTable01",
        section: "settings.section.help",
        trail: ["settings.row.featureLab"],
        target: { page: "/settings/feature-lab" },
    },
    {
        id: "featureLabSwapTime",
        title: "settings.featureLab.swapTime",
        icon: "TextFont",
        section: "settings.section.help",
        trail: ["settings.row.featureLab"],
        target: { page: "/settings/feature-lab" },
    },
    {
        id: "suggest",
        title: "settings.row.suggest",
        icon: "Lightbulb",
        section: "settings.section.help",
        target: { page: "/settings/suggest" },
    },
    {
        id: "contactSupport",
        title: "settings.row.contactSupport",
        icon: "Lifebuoy",
        section: "settings.section.help",
        keywords: "settings.search.keywords.contactSupport",
        target: { page: "/settings/help", row: true },
    },
    {
        id: "tour",
        title: "settings.row.tour",
        icon: "Tap01",
        section: "settings.section.help",
        keywords: "settings.search.keywords.tour",
        target: { page: "/settings/help", row: true },
    },
    {
        id: "credits",
        title: "settings.controls.credits",
        icon: "InformationCircle",
        section: "settings.section.help",
        keywords: "settings.search.keywords.about",
        target: { page: "/settings/about" },
    },
    {
        id: "privacy",
        title: "settings.row.privacy",
        icon: "LegalDocument01",
        section: "settings.section.help",
        target: { page: "/settings/help", row: true },
    },
    {
        id: "terms",
        title: "settings.row.terms",
        icon: "LegalDocument01",
        section: "settings.section.help",
        target: { page: "/settings/help", row: true },
    },
    {
        id: "aboutRate",
        title: "settings.row.rate",
        icon: "Star",
        section: "settings.section.help",
        trail: ["settings.controls.credits"],
        target: { page: "/settings/about" },
    },
    {
        id: "aboutShare",
        title: "settings.row.share",
        icon: "Share08",
        section: "settings.section.help",
        trail: ["settings.controls.credits"],
        target: { page: "/settings/about" },
    },
    {
        id: "aboutWeb",
        title: "settings.row.useWeb",
        icon: "Globe",
        section: "settings.section.help",
        trail: ["settings.controls.credits"],
        target: { page: "/settings/about" },
    },
    {
        id: "aboutFollow",
        title: "settings.row.followX",
        icon: "NewTwitter",
        section: "settings.section.help",
        trail: ["settings.controls.credits"],
        target: { page: "/settings/about" },
    },
    {
        id: "aboutOutlayrRepo",
        title: "settings.about.outlayrRepo",
        icon: "SourceCode",
        section: "settings.section.help",
        trail: ["settings.controls.credits"],
        target: { page: "/settings/about" },
    },
    {
        id: "aboutDimeRepo",
        title: "settings.about.dimeRepo",
        icon: "Favourite",
        section: "settings.section.help",
        trail: ["settings.controls.credits"],
        target: { page: "/settings/about" },
    },
    {
        id: "aboutGpl",
        title: "settings.about.gplLink",
        icon: "License",
        section: "settings.section.help",
        trail: ["settings.controls.credits"],
        target: { page: "/settings/about" },
    },
    {
        id: "aboutLicenses",
        title: "settings.about.openSourceLicenses",
        icon: "LegalDocument01",
        section: "settings.section.help",
        trail: ["settings.controls.credits"],
        target: { page: "/settings/about" },
    },
] as const satisfies readonly SettingsSearchEntryFields[];

export type SettingsSearchEntry = (typeof SETTINGS_SEARCH_INDEX)[number] & SettingsSearchEntryFields;

/** The literal tuple widened for iteration: optional fields must read on every entry, not only where they are set. */
export const SETTINGS_SEARCH_ENTRIES: readonly SettingsSearchEntry[] = SETTINGS_SEARCH_INDEX;

export function settingsSearchEntry(id: string): SettingsSearchEntry | undefined {
    return SETTINGS_SEARCH_ENTRIES.find((entry) => entry.id === id);
}

export function settingsSearchHref({ id, target }: Pick<SettingsSearchEntryFields, "id" | "target">): Href {
    return "row" in target ? { params: { focus: id }, pathname: target.page } : target.page;
}

function offeredSettings(hasSession: boolean): SettingsSearchEntry[] {
    return SETTINGS_SEARCH_ENTRIES.filter(
        (entry) => entry.available !== false && (hasSession || entry.needsSession !== true)
    );
}

type EntryId = SettingsSearchEntry["id"];

const PAGE_GROUPS: readonly { ids: ReadonlySet<EntryId>; title: TranslationKey }[] = [
    {
        ids: new Set(["ledgerArea", "categories", "timeFrames", "upcoming", "moneyArea", "integrations"]),
        title: "settings.home.group.money",
    },
    { ids: new Set(["colorScheme", "notifications"]), title: "settings.home.group.yours" },
    { ids: new Set(["privacyArea", "dataArea", "helpArea"]), title: "settings.home.group.calm" },
];

const GROUPED: ReadonlySet<EntryId> = new Set(PAGE_GROUPS.flatMap((group) => [...group.ids]));

export interface SettingsGroup {
    entries: readonly SettingsSearchEntry[];
    title: TranslationKey;
}

/** What search offers before anything is typed: the pages as Settings groups them, then every single option. */
export function settingsToBrowse(hasSession: boolean): readonly SettingsGroup[] {
    const offered = offeredSettings(hasSession);
    return [
        ...PAGE_GROUPS.map(({ ids, title }): SettingsGroup => ({
            entries: offered.filter((entry) => ids.has(entry.id)),
            title,
        })),
        { entries: offered.filter((entry) => !GROUPED.has(entry.id)), title: "settings.home.group.options" },
    ];
}

/** Where a result lives. Empty for a page of its own, which its title already names. */
export function settingsTrail(t: TranslateFn, { section, title, trail = [] }: SettingsSearchEntry): string {
    return section === title ? "" : [section, ...trail].map((key) => t(key)).join(" › ");
}

export function matchingSettings(t: TranslateFn, query: string, hasSession: boolean): SettingsSearchEntry[] {
    if (!query.trim()) {
        return [];
    }
    const searchable = offeredSettings(hasSession).map((entry) => ({
        context: [
            ...(entry.trail ?? []).map((key) => t(key)),
            t(entry.section),
            entry.keywords === undefined ? "" : t(entry.keywords),
        ]
            .filter((part) => part.length > 0)
            .join(" "),
        id: entry.id,
        title: t(entry.title),
    }));
    return matchSettings(searchable, query).flatMap((id) => {
        const entry = settingsSearchEntry(id);
        return entry === undefined ? [] : [entry];
    });
}
