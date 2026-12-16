import { decimalsFor } from "@outlayr/money/currency";
import { useIntlayer } from "react-intlayer";

import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { useLedgerCommitter } from "@/components/dashboard/shell/ledger-committer";
import { parseAmount } from "@/lib/account-writes";
import type { EntryProblem, EntryValues } from "@/lib/entry-writes";
import { createdEntry, draftOf, entryProblem, wallText } from "@/lib/entry-writes";
import { useNumberLocale } from "@/lib/exchange-locale";
import { track } from "@/lib/launch-analytics";
import { wallTimeExists } from "@/lib/ledger";
import { useDisplayFormat } from "@/lib/ledger-settings";
import { newLink } from "@/lib/rule-writes";

import { useIncomingRules } from "../rules/incoming";
import { merchantOf } from "./entry-form-parts";

export const ruleInput = (values: EntryValues) => ({
    amount: parseAmount(values.amountText, decimalsFor(values.currency)),
    details: values.details,
    income: values.income,
    note: values.note,
});

/** Saves a new entry the way Add entry does, rules included, and answers with the problem that stopped it. */
export function useAddEntry(source: "form" | "voice" = "form") {
    const { ledger } = useDashboard();
    const committer = useLedgerCommitter();
    const { money } = useDisplayFormat();
    const rules = useIncomingRules();
    const { form } = useIntlayer("dashboard-transactions");
    const numberLocale = useNumberLocale();
    return (values: EntryValues, receipt?: string, onCreated?: (id: string) => void): EntryProblem | null => {
        if (values.dateText !== "" && !wallTimeExists(values.dateText, ledger.offsetAt)) {
            return "time";
        }
        const at = Date.now();
        const current = committer.current();
        const ruled = rules(ruleInput(values));
        const filled =
            values.categoryId === null && ruled.categoryId !== null
                ? { ...values, categoryId: ruled.categoryId }
                : values;
        const draft = {
            ...draftOf(
                current,
                filled,
                null,
                form.feeNote({ merchant: merchantOf(ledger, filled) }).value,
                numberLocale
            ),
            receipt,
        };
        // The default minute keeps its seconds, so entries added back to back stay in the order they were typed.
        const dated = values.dateText === wallText(at, ledger) ? { ...draft, date: at } : draft;
        const found = entryProblem(current, dated, null, at);
        if (found !== null) {
            return found;
        }
        const id = crypto.randomUUID();
        const links = ruled.tagIds.map((tagId) => newLink(id, tagId, at));
        void committer
            .commit([...createdEntry(current, id, dated, at), ...links], {
                detail: `${merchantOf(current, filled)} · ${money(draft.amount, draft.currency)}`,
                failed: form.saveFailed.value,
                saved: form.added.value,
            })
            .then((saved) => {
                if (saved) {
                    track({
                        event: "transaction_saved",
                        properties: { mode: "create", source, transaction_type: values.income ? "income" : "expense" },
                    });
                }
            });
        onCreated?.(id);
        return null;
    };
}
