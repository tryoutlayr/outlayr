import { useYieldRatePrompt } from "@/components/account-editor/yield-rate-prompt";
import type { ToolbarAction } from "@/components/toolbar-action";
import type { Account } from "@/data/accounts-core";
import type { Database } from "@/db/client";
import { interestRateText } from "@/domain/interest-rate";
import { useLanguage, useTranslation } from "@/i18n/context";
import { notifyFailure } from "@/lib/notify";
import { updateAccountCommand } from "@/state/accounts-commands";
import { SILENT } from "@/state/atom-command";
import { useAtomAction } from "@/state/use-atom-action";

export function useInterestRateAction(account: Account, db: Database) {
    const t = useTranslation();
    const { language } = useLanguage();
    const updateAccount = useAtomAction(
        updateAccountCommand,
        { onFailure: () => notifyFailure({ title: t("accounts.error.saveFailed") }) },
        SILENT
    );

    const prompt = useYieldRatePrompt(
        account.interestRate === null ? "" : interestRateText(account.interestRate, language),
        (_, interestRate) => updateAccount({ db, id: account.id, patch: { interestRate } })
    );

    const item: ToolbarAction = {
        icon: "percent",
        id: "interest",
        label: t("debts.interest.title"),
        onPress: prompt.open,
    };

    return { dialog: prompt.dialog, item };
}
