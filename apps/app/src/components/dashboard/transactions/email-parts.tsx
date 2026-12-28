import { useWhen } from "@outlayr/shared/lifecycle";

import { MerchantTile } from "@/components/ledger/tiles";
import { preloadable } from "@/lib/preloadable";

import { useEmailSources } from "./use-email-questions";

// Few ledgers have a bank email, so what shows one loads once there is one, before anyone opens it.
const facts = () => import("./email-facts");
const [EntryFacts, preloadEntryFacts] = preloadable(() => facts().then((module) => module.EntryFacts));
const [TransferFacts, preloadTransferFacts] = preloadable(() => facts().then((module) => module.TransferFacts));

/** The letter tile is also what the logo shows until its image arrives. */
export const [BankLogo, preloadBankLogo] = preloadable(
    () => facts().then((module) => module.BankLogo),
    ({ bank }) => <MerchantTile name={bank} size="md" />
);

export const [QuestionPane, preloadQuestionPane] = preloadable(() =>
    import("./question-pane").then((module) => module.QuestionPane)
);

const warm = (...loads: (() => Promise<void>)[]) => {
    for (const load of loads) {
        // Without the code ahead of time, the part still loads when it first shows.
        load().catch(() => undefined);
    }
    return undefined;
};

export function usePreloadEmailParts(asked: boolean) {
    const filed = useEmailSources().length > 0;
    useWhen(asked, () => warm(preloadBankLogo, preloadQuestionPane));
    useWhen(filed, () => warm(preloadEntryFacts, preloadTransferFacts));
}

/** Only the newest emails are known, so an older entry simply has none of this. */
export function EntryEmail({ entryId }: { entryId: string }) {
    const source = useEmailSources().find((each) => each.entryId === entryId && each.transferId === null);
    return source ? <EntryFacts source={source} /> : null;
}

export function TransferEmails({ transferId }: { transferId: string }) {
    const sources = useEmailSources().filter((each) => each.transferId === transferId);
    return sources.length === 0 ? null : <TransferFacts sources={sources} />;
}
