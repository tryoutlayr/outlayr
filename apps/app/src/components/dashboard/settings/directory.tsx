import Calendar03Icon from "@hugeicons/core-free-icons/Calendar03Icon";
import CheckmarkBadge01Icon from "@hugeicons/core-free-icons/CheckmarkBadge01Icon";
import CloudIcon from "@hugeicons/core-free-icons/CloudIcon";
import DashboardSpeed01Icon from "@hugeicons/core-free-icons/DashboardSpeed01Icon";
import Database01Icon from "@hugeicons/core-free-icons/Database01Icon";
import DollarCircleIcon from "@hugeicons/core-free-icons/DollarCircleIcon";
import InformationCircleIcon from "@hugeicons/core-free-icons/InformationCircleIcon";
import Mail01Icon from "@hugeicons/core-free-icons/Mail01Icon";
import Notification03Icon from "@hugeicons/core-free-icons/Notification03Icon";
import Plug01Icon from "@hugeicons/core-free-icons/Plug01Icon";
import PreferenceHorizontalIcon from "@hugeicons/core-free-icons/PreferenceHorizontalIcon";
import Tag01Icon from "@hugeicons/core-free-icons/Tag01Icon";
import UserAdd01Icon from "@hugeicons/core-free-icons/UserAdd01Icon";
import UserIcon from "@hugeicons/core-free-icons/UserIcon";
import type { IconSvgElement } from "@hugeicons/react";
import { useQuery } from "@tanstack/react-query";
import { useContext, useSyncExternalStore } from "react";
import type { ReactNode } from "react";
import { useIntlayer } from "react-intlayer";

import { bankOverviewQuery, limitsQuery } from "@/lib/account-state";
import { LedgerSettingsContext } from "@/lib/ledger-settings";
import { INITIAL_SYNC, readSync, subscribeSync } from "@/lib/sync-status";

export const SECTION_IDS = [
    "profile",
    "account",
    "invite",
    "about",
    "preferences",
    "time",
    "currency",
    "notifications",
    "email",
    "categories",
    "connections",
    "sync",
    "data",
    "plan",
    "usage",
] as const;

export type SectionId = (typeof SECTION_IDS)[number];

export type SettingsPath =
    | "/settings/profile"
    | "/settings/account"
    | "/settings/invite"
    | "/settings/about"
    | "/settings/preferences"
    | "/settings/time"
    | "/settings/currency"
    | "/settings/notifications"
    | "/settings/email"
    | "/settings/categories"
    | "/settings/connections"
    | "/settings/connections/webhooks"
    | "/settings/sync"
    | "/settings/data"
    | "/settings/plan"
    | "/settings/usage";

export const SECTION_GROUPS: readonly (readonly SectionId[])[] = [
    ["profile", "account", "invite", "about"],
    ["preferences", "time", "currency", "notifications", "email"],
    ["categories", "connections", "sync", "data"],
    ["plan", "usage"],
];

export const SECTION_META: Record<SectionId, { icon: IconSvgElement; to: SettingsPath }> = {
    profile: { icon: UserIcon, to: "/settings/profile" },
    account: { icon: UserIcon, to: "/settings/account" },
    invite: { icon: UserAdd01Icon, to: "/settings/invite" },
    about: { icon: InformationCircleIcon, to: "/settings/about" },
    preferences: { icon: PreferenceHorizontalIcon, to: "/settings/preferences" },
    time: { icon: Calendar03Icon, to: "/settings/time" },
    currency: { icon: DollarCircleIcon, to: "/settings/currency" },
    notifications: { icon: Notification03Icon, to: "/settings/notifications" },
    email: { icon: Mail01Icon, to: "/settings/email" },
    categories: { icon: Tag01Icon, to: "/settings/categories" },
    connections: { icon: Plug01Icon, to: "/settings/connections" },
    sync: { icon: CloudIcon, to: "/settings/sync" },
    data: { icon: Database01Icon, to: "/settings/data" },
    plan: { icon: CheckmarkBadge01Icon, to: "/settings/plan" },
    usage: { icon: DashboardSpeed01Icon, to: "/settings/usage" },
};

export const SECTION_FIELD_ID: Record<SectionId, string> = {
    profile: "section.profile",
    account: "section.account",
    invite: "section.invite",
    about: "section.about",
    preferences: "section.preferences",
    time: "section.time",
    currency: "section.currency",
    notifications: "section.notifications",
    email: "section.email",
    categories: "section.categories",
    connections: "section.connections",
    sync: "section.sync",
    data: "section.data",
    plan: "section.plan",
    usage: "section.usage",
};

export const sectionIdOfPathname = (pathname: string): SectionId | null => {
    const segment = pathname.split("/").at(2);
    if (segment === undefined) {
        return null;
    }
    return SECTION_IDS.find((id) => id === segment) ?? null;
};

export interface SettingHint {
    label: ReactNode;
    tone: "muted" | "warn";
}

export function useNeedsSignIn() {
    const copy = useIntlayer("dashboard-settings");
    return (count: number) => (count === 1 ? copy.frame.needsSignInOne : copy.frame.needsSignInMany({ count }));
}

/** Live status shown beside destinations and in the hub: unknown answers stay absent, never a default. */
export function useSettingsLive() {
    const copy = useIntlayer("dashboard-settings");
    const syncCopy = useIntlayer("dashboard-sync");
    const { currency } = useContext(LedgerSettingsContext);
    const { data: limits } = useQuery(limitsQuery);
    const { data: banks } = useQuery(bankOverviewQuery);
    const sync = useSyncExternalStore(subscribeSync, readSync, () => INITIAL_SYNC);
    const needsSignIn = useNeedsSignIn();
    const relink = banks?.accounts.filter((account) => account.status === "relink").length ?? 0;
    const hints: Partial<Record<SectionId, SettingHint>> = {};
    if (currency !== "") {
        hints.currency = { label: currency, tone: "muted" };
    }
    if (relink > 0) {
        hints.connections = { label: needsSignIn(relink), tone: "warn" };
    }
    if (sync.status === "upToDate") {
        hints.sync = { label: syncCopy.on, tone: "muted" };
    } else if (sync.status === "failed") {
        hints.sync = { label: syncCopy.failed, tone: "muted" };
    } else {
        hints.sync = { label: syncCopy.syncing, tone: "muted" };
    }
    if (limits !== undefined && limits !== null) {
        hints.plan = {
            label: limits.pro ? copy.usage.pro : copy.usage.free,
            tone: "muted",
        };
    }
    return { banks, hints, limits, relink, sync };
}
