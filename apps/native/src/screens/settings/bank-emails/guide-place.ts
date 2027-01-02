import { resolveInstitutionDomain } from "@outlayr/money/institution-map";

import { useBankAccounts } from "@/data/accounts";
import { useMeta } from "@/data/app-meta";
import { profileRegistry } from "@/data/profile-registry";
import type { Database } from "@/db/client";
import { isWatching, RECOGNIZED_BANKS } from "@/domain/bank-email-guide";
import type { BankEmailGuide, MailService } from "@/domain/bank-email-guide";
import { usePageRouter } from "@/navigation/page-router";
import { SILENT } from "@/state/atom-command";
import { saveBankEmailGuideCommand } from "@/state/bank-email-commands";
import { useAtomAction } from "@/state/use-atom-action";

export function useGuide() {
    const guide = useMeta(profileRegistry(), "bankEmailGuide");
    const write = useAtomAction(saveBankEmailGuideCommand, {}, SILENT);
    return {
        finish: () => write(null),
        guide,
        /** Going back to look at an earlier step keeps the furthest one, or the other device would resume too early. */
        reach: (service: MailService, step: number, senders: readonly string[]) => {
            if (guide?.service === service && guide.step >= step && guide.senders.join(",") === senders.join(",")) {
                return;
            }
            write({ at: Date.now(), senders: [...senders], service, step });
        },
    };
}

export function useOpenGuide() {
    const router = usePageRouter();
    return (guide: BankEmailGuide) => {
        const { service } = guide;
        if (guide.step === 0) {
            router.push({ params: { service }, pathname: "/settings/integrations/emails/senders" });
        } else if (isWatching(guide)) {
            router.push("/settings/integrations/emails/watch");
        } else {
            router.push({
                params: { service, step: String(guide.step) },
                pathname: "/settings/integrations/emails/guide",
            });
        }
    };
}

/** Banks the person already has an account at come first, already chosen. */
export function useBankChoices(db: Database) {
    const names = new Set(
        useBankAccounts(db).flatMap((account) => resolveInstitutionDomain(account.name.toLowerCase()) ?? [])
    );
    const held = RECOGNIZED_BANKS.filter((bank) => names.has(resolveInstitutionDomain(bank.name.toLowerCase()) ?? ""));
    return {
        banks: [...held, ...RECOGNIZED_BANKS.filter((bank) => !held.includes(bank))],
        held: held.flatMap((bank) => bank.domains),
    };
}
