import type { ComponentType } from "react";

import Categories from "@/app/settings/categories";
import ReorderCategories from "@/app/settings/categories/reorder";
import AssistantDetail from "@/app/settings/integrations/connected/[id]";
import LicenseDetail from "@/app/settings/licenses/[name]";
import type { TranslationKey } from "@/i18n/catalog";
import { ROOT_STACK } from "@/lib/root-stack";
import { About } from "@/screens/settings/about";
import { Account } from "@/screens/settings/account";
import { AppIcon } from "@/screens/settings/app-icon";
import { AppearanceSettings } from "@/screens/settings/appearance";
import { BankEmails } from "@/screens/settings/bank-emails";
import { BankEmailComputer } from "@/screens/settings/bank-emails/computer";
import { BankEmailForwarding } from "@/screens/settings/bank-emails/forwarding";
import { BankEmailGuideStep } from "@/screens/settings/bank-emails/guide";
import { BankEmailSender, BankEmailUnverified } from "@/screens/settings/bank-emails/message";
import { BankEmailReviewer } from "@/screens/settings/bank-emails/review";
import { BankEmailSenders } from "@/screens/settings/bank-emails/senders";
import { BankEmailTrouble } from "@/screens/settings/bank-emails/trouble";
import { BankEmailWatch } from "@/screens/settings/bank-emails/watch";
import { BankNotifications } from "@/screens/settings/bank-notifications";
import { LinkedBanks } from "@/screens/settings/banks";
import { Conversations } from "@/screens/settings/conversations";
import { Currency } from "@/screens/settings/currency";
import { DataSettings } from "@/screens/settings/data";
import { RecentlyDeleted } from "@/screens/settings/deleted";
import { EraseData } from "@/screens/settings/erase";
import { ExportData } from "@/screens/settings/export";
import { FeatureLab } from "@/screens/settings/feature-lab";
import { HelpSettings } from "@/screens/settings/help";
import { Integrations } from "@/screens/settings/integrations";
import { InviteFriends } from "@/screens/settings/invite";
import { Licenses } from "@/screens/settings/licenses";
import { LogSettings } from "@/screens/settings/log";
import { MessageSenders } from "@/screens/settings/message-senders";
import { MoneySettings } from "@/screens/settings/money";
import { Notifications } from "@/screens/settings/notifications";
import { PrivacySettings } from "@/screens/settings/privacy";
import { RestoreData } from "@/screens/settings/restore";
import { Sync } from "@/screens/settings/sync";
import { TimeFrames } from "@/screens/settings/time";
import { TimeZonePicker } from "@/screens/settings/time-zone";
import { Upcoming } from "@/screens/settings/upcoming";
import { Usage } from "@/screens/settings/usage";
import { Wallet } from "@/screens/settings/wallet";
import { Webhooks } from "@/screens/settings/webhooks";

/** The pages the list opens, by the path each has on a phone. */
export const AREAS = {
    "/settings/account": Account,
    "/settings/appearance": AppearanceSettings,
    "/settings/data": DataSettings,
    "/settings/help": HelpSettings,
    "/settings/integrations": Integrations,
    "/settings/invite": InviteFriends,
    "/settings/log": LogSettings,
    "/settings/money": MoneySettings,
    "/settings/notifications": Notifications,
    "/settings/privacy": PrivacySettings,
} as const satisfies Record<string, ComponentType>;

export type AreaPath = keyof typeof AREAS;

interface Subpage {
    Page: ComponentType;
    /** The area whose row leads here, which search opens under it. */
    area: AreaPath;
}

/**
 * The pages an area opens, in the pane too. The rest cover the screen: every sheet, the email sign-in, which counts its
 * steps on the root stack, and the import, which the first run shares.
 */
const SUBPAGES = {
    "/settings/about": { Page: About, area: "/settings/help" },
    "/settings/app-icon": { Page: AppIcon, area: "/settings/appearance" },
    "/settings/categories": { Page: Categories, area: "/settings/log" },
    "/settings/categories/reorder": { Page: ReorderCategories, area: "/settings/log" },
    "/settings/conversations": { Page: Conversations, area: "/settings/privacy" },
    "/settings/currency": { Page: Currency, area: "/settings/money" },
    "/settings/deleted": { Page: RecentlyDeleted, area: "/settings/data" },
    "/settings/erase": { Page: EraseData, area: "/settings/data" },
    "/settings/export": { Page: ExportData, area: "/settings/data" },
    "/settings/feature-lab": { Page: FeatureLab, area: "/settings/help" },
    "/settings/integrations/bank": { Page: BankNotifications, area: "/settings/integrations" },
    "/settings/integrations/banks": { Page: LinkedBanks, area: "/settings/integrations" },
    "/settings/integrations/connected/[id]": { Page: AssistantDetail, area: "/settings/integrations" },
    "/settings/integrations/emails": { Page: BankEmails, area: "/settings/integrations" },
    "/settings/integrations/emails/computer": { Page: BankEmailComputer, area: "/settings/integrations" },
    "/settings/integrations/emails/forwarding": { Page: BankEmailForwarding, area: "/settings/integrations" },
    "/settings/integrations/emails/guide": { Page: BankEmailGuideStep, area: "/settings/integrations" },
    "/settings/integrations/emails/review": { Page: BankEmailReviewer, area: "/settings/integrations" },
    "/settings/integrations/emails/sender": { Page: BankEmailSender, area: "/settings/integrations" },
    "/settings/integrations/emails/senders": { Page: BankEmailSenders, area: "/settings/integrations" },
    "/settings/integrations/emails/trouble": { Page: BankEmailTrouble, area: "/settings/integrations" },
    "/settings/integrations/emails/unverified": { Page: BankEmailUnverified, area: "/settings/integrations" },
    "/settings/integrations/emails/watch": { Page: BankEmailWatch, area: "/settings/integrations" },
    "/settings/integrations/messages": { Page: MessageSenders, area: "/settings/integrations" },
    "/settings/integrations/wallet": { Page: Wallet, area: "/settings/integrations" },
    "/settings/integrations/webhooks": { Page: Webhooks, area: "/settings/integrations" },
    "/settings/licenses": { Page: Licenses, area: "/settings/help" },
    "/settings/licenses/[name]": { Page: LicenseDetail, area: "/settings/help" },
    "/settings/restore": { Page: RestoreData, area: "/settings/data" },
    "/settings/sync": { Page: Sync, area: "/settings/account" },
    "/settings/time": { Page: TimeFrames, area: "/settings/log" },
    "/settings/time-zone": { Page: TimeZonePicker, area: "/settings/log" },
    "/settings/upcoming": { Page: Upcoming, area: "/settings/log" },
    "/settings/usage": { Page: Usage, area: "/settings/account" },
} as const satisfies Record<string, Subpage>;

const TITLES: ReadonlyMap<string, TranslationKey> = new Map(
    ROOT_STACK.flatMap(({ screens }) =>
        screens.flatMap((screen) =>
            "titleKey" in screen ? [[`/${screen.name.replace(/\/index$/u, "")}`, screen.titleKey] as const] : []
        )
    )
);

const isArea = (path: string): path is AreaPath => Object.hasOwn(AREAS, path);
const isSubpage = (path: string): path is keyof typeof SUBPAGES => Object.hasOwn(SUBPAGES, path);

export type PanePath = AreaPath | keyof typeof SUBPAGES;

export const isPanePath = (path: string): path is PanePath => isArea(path) || isSubpage(path);

export interface PaneTarget {
    Page: ComponentType;
    /** The area it belongs to, itself for an area. */
    area: AreaPath;
    /** Its title on a phone. Absent for a page that writes its own. */
    titleKey?: TranslationKey;
}

/** The page a path opens in the pane, or undefined when it opens over the whole screen. */
export function paneTarget(path: string): PaneTarget | undefined {
    const titleKey = TITLES.get(path);
    if (isArea(path)) {
        return { Page: AREAS[path], area: path, titleKey };
    }
    return isSubpage(path) ? { ...SUBPAGES[path], titleKey } : undefined;
}
