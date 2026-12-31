import type { ProStatus } from "@/domain/pro-status";
import type { TranslateFn } from "@/i18n/context";
import type { Language } from "@/i18n/languages";

import { accountLabel } from "./account";
import type { AccountState } from "./account";
import { formatSentenceDate } from "./dates";
import { syncStatusLabel } from "./sync-status";
import type { SyncLabelProbe } from "./sync-status";

export interface ProfileProbe {
    account: AccountState;
    /** Null while the free plan's limits don't apply. */
    autologs: { cap: number; used: number } | null;
    paymentFailed: boolean;
    /** Null until the store answers. */
    plan: "free" | "pro" | null;
    status: ProStatus | null;
    sync: SyncLabelProbe;
}

export interface ProfileView {
    badge: "free" | "pro" | "signIn" | null;
    detail: string | null;
    failed?: boolean;
    title: string;
}

function syncText(sync: SyncLabelProbe, t: TranslateFn): string {
    const label = syncStatusLabel(sync);
    if (label.key === "settings.sync.upToDate") {
        return t("settings.home.upToDate");
    }
    return label.count === undefined ? t(label.key) : t(label.key, { count: label.count });
}

/** What the first row of Settings says about the account and its plan. A failure outranks a date, a date a status. */
export function profileView(probe: ProfileProbe, t: TranslateFn, language: Language): ProfileView {
    const { account, autologs, plan, status, sync } = probe;
    const isPro = plan === "pro";
    if (account.kind === "pending") {
        return { badge: null, detail: null, title: t("settings.account.checking") };
    }
    if (account.kind === "signed-out") {
        const title = t("settings.home.signedOut");
        if (isPro) {
            return { badge: "pro", detail: t("settings.panel.notOnAccount"), title };
        }
        const sessionEnded = sync.enabled && sync.signedOut;
        return {
            badge: "signIn",
            detail: t(sessionEnded ? "settings.sync.signedOut" : "settings.panel.signedOutDetail"),
            title,
        };
    }
    const title = accountLabel(account.user, t);
    if (isPro) {
        if (probe.paymentFailed) {
            return { badge: "pro", detail: t("settings.home.paymentFailed"), failed: true, title };
        }
        if (status?.kind === "trial" || status?.kind === "ends") {
            const key = status.kind === "trial" ? "pro.status.trial" : "settings.home.ends";
            return { badge: "pro", detail: t(key, { date: formatSentenceDate(status.on, language) }), title };
        }
        return { badge: "pro", detail: syncText(sync, t), title };
    }
    const held = sync.enabled && sync.heldByLimit;
    return {
        badge: plan,
        detail:
            autologs === null || held
                ? syncText(sync, t)
                : t("settings.home.autologs", { cap: autologs.cap, used: Math.min(autologs.used, autologs.cap) }),
        title,
    };
}
