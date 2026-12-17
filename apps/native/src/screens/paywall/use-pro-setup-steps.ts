import { useRouter } from "expo-router";

import { useDatabase } from "@/contexts/local-data-context";
import { useAccounts } from "@/data/accounts";
import { useProfiles } from "@/data/profiles";
import { useSyncStatus } from "@/data/use-sync-status";
import { freeLimitUsage } from "@/domain/pro-limits";
import type { ProSetupRow, ProSetupStep } from "@/domain/pro-setup";
import { proSetupSteps } from "@/domain/pro-setup";
import { useBankEntry } from "@/hooks/use-bank-overview";
import { useCreateAccount } from "@/hooks/use-pro-gate";
import { useProfileSharingEnabled } from "@/hooks/use-profile-sharing";
import type { TranslatableKey } from "@/i18n/catalog";
import type { TranslateFn } from "@/i18n/context";
import { useAuthSession } from "@/lib/auth-session";
import { useJoinedProfiles } from "@/lib/joined-profiles";
import { posthog } from "@/lib/posthog";
import { PRO_SETUP_ROUTE } from "@/lib/pro-setup-routes";
import { useIntegrationsOn } from "@/screens/settings/integrations-on";

export const PRO_SETUP_TITLE = {
    accounts: "settings.row.accounts",
    autolog: "pro.setup.autolog",
    bank: "settings.banks.linkTitle",
    profiles: "profiles.title",
    sync: "settings.row.sync",
} as const satisfies Record<ProSetupStep, TranslatableKey>;

const VALUE = {
    accounts: ({ count, done }: ProSetupRow, t: TranslateFn) =>
        done ? t("pro.setup.accounts.done", { count: count ?? 0 }) : t("pro.setup.accounts.open"),
    autolog: ({ done }: ProSetupRow, t: TranslateFn) => t(done ? "common.on" : "common.off"),
    bank: ({ done }: ProSetupRow, t: TranslateFn) => t(done ? "settings.banks.detail.linked" : "pro.setup.bank.open"),
    profiles: ({ count, done }: ProSetupRow, t: TranslateFn) =>
        done ? String(count ?? 0) : t("pro.setup.profiles.open"),
    sync: ({ done }: ProSetupRow, t: TranslateFn) => t(done ? "common.on" : "common.off"),
} satisfies Record<ProSetupStep, (row: ProSetupRow, t: TranslateFn) => string>;

export function setupValueOf(row: ProSetupRow, t: TranslateFn): string {
    return VALUE[row.step](row, t);
}

/** The checklist rows the status screen and the plan section both read. */
export function useProSetupSteps(banking: boolean): ProSetupRow[] {
    const db = useDatabase();
    const sync = useSyncStatus(db);
    const { accountId } = useAuthSession();
    const bank = useBankEntry();
    const sharing = useProfileSharingEnabled();
    const { accounts } = freeLimitUsage(useAccounts(db));
    const autologOn = useIntegrationsOn(db) > 0;
    const profiles = useProfiles();
    const joined = useJoinedProfiles();
    const profileCount = profiles.length + joined.length;
    return proSetupSteps({
        accounts,
        autologOn,
        bank: banking && bank.shown ? bank.accounts > 0 : "hidden",
        profiles: sharing ? profileCount : "hidden",
        syncOn: accountId !== null && sync.enabled && !sync.signedOut && sync.heldByLimit === null,
    });
}

export type ProSetupSurface = "settings" | "status" | "post_purchase";

export type ProTutorialStepId = "autolog" | "bank" | "connect";

export interface ProTutorialStep {
    readonly actions: readonly ProSetupStep[];
    readonly done: boolean;
    readonly id: ProTutorialStepId;
}

/** The post-purchase tutorial's steps, built from the same checklist rows and done states. */
export function useProTutorialSteps(banking: boolean, bankAvailable: boolean): ProTutorialStep[] {
    const rows = useProSetupSteps(banking);
    const row = (step: ProSetupStep) => rows.find((candidate) => candidate.step === step);
    const sync = row("sync");
    const autolog = row("autolog");
    const bank = row("bank");
    const profiles = row("profiles");
    const steps: ProTutorialStep[] = [{ actions: ["autolog"], done: autolog?.done ?? false, id: "autolog" }];
    if (banking && bankAvailable) {
        steps.push({ actions: ["bank"], done: bank?.done ?? false, id: "bank" });
    }
    if (sync !== undefined) {
        const actions: ProSetupStep[] = profiles === undefined ? ["sync"] : ["sync", "profiles"];
        steps.push({
            actions,
            done: sync.done && (profiles === undefined || profiles.done),
            id: "connect",
        });
    }
    return steps;
}

export function useProSetupStepPress(surface: ProSetupSurface) {
    const router = useRouter();
    const createAccount = useCreateAccount();
    return (step: ProSetupStep) => {
        posthog?.capture("pro_setup_step_opened", { step, surface });
        if (surface === "status" || surface === "post_purchase") {
            // The paywall and tutorial are modals: leave before the step's screen takes the stack.
            router.back();
        }
        if (step === "accounts") {
            createAccount();
            return;
        }
        router.push(PRO_SETUP_ROUTE[step]);
    };
}
