import type { AccountBalance } from "@outlayr/money/account-balance";
import { Stack } from "expo-router";
import { Share } from "react-native";

import { DetailActions } from "@/components/detail-actions";
import type { ToolbarAction, ToolbarButtonAction } from "@/components/toolbar-action";
import { toolbarIcon } from "@/components/toolbar-icons";
import { stackMenuActions } from "@/components/toolbar-menu";
import type { Account } from "@/data/accounts-core";
import { useLedgerZone } from "@/data/ledger-zone";
import type { PayoffLine } from "@/data/payoff-plans";
import { useDeferredDelete } from "@/data/use-deferred-delete";
import type { Database } from "@/db/client";
import { debtStanding } from "@/domain/debt-choices";
import { debtReminderMessage } from "@/domain/debt-reminder";
import { useLanguage, useTranslation } from "@/i18n/context";
import { notifyFailure } from "@/lib/notify";
import { ScreenChrome } from "@/navigation/list-detail";
import { updateAccountCommand } from "@/state/accounts-commands";
import { SILENT } from "@/state/atom-command";
import { useAtomAction } from "@/state/use-atom-action";

import { personDeleteNotice } from "./debts-wording";
import { useInterestRateAction } from "./interest-rate-action";
import { payoffMenuItems } from "./payoff-menu-actions";
import type { PayoffPlanControls } from "./use-payoff-plan";
import { usePersonRename } from "./use-person-rename";

/** Writes the name alone: the account editor only knows assets and liabilities. */
export function PersonToolbar({
    account,
    balance,
    db,
    payoff,
    plan,
}: {
    account: Account;
    balance: AccountBalance;
    db: Database;
    payoff: PayoffLine | null;
    plan: PayoffPlanControls;
}) {
    const t = useTranslation();
    const { language } = useLanguage();
    const { requestDelete } = useDeferredDelete("account");
    const zone = useLedgerZone(db);
    const interest = useInterestRateAction(account, db);
    const updateAccount = useAtomAction(
        updateAccountCommand,
        { onFailure: () => notifyFailure({ title: t("accounts.error.saveFailed") }) },
        SILENT
    );

    const owesYou = balance.exact && debtStanding(balance.total, account.currency) === "owesYou";
    const share = () => {
        void Share.share({
            message: debtReminderMessage({
                amount: balance.total,
                currency: account.currency,
                dueDate: payoff !== null && payoff.endedOn === null ? payoff.targetDate : null,
                language,
                name: account.name,
                zone,
            }),
        });
    };

    const rename = usePersonRename(account.name, (next) => {
        const name = next.trim();
        if (name !== "" && name !== account.name) {
            updateAccount({ db, id: account.id, patch: { name } });
        }
    });

    const actions: ToolbarAction[] = [
        { id: "rename", label: t("debts.person.rename"), onPress: rename.open },
        ...payoffMenuItems(plan, t("debts.plan.payBackBy"), t),
        interest.item,
        {
            destructive: true,
            icon: "trash",
            id: "delete",
            label: t("common.delete"),
            onPress: () => requestDelete(account.id, personDeleteNotice(t, account.name)),
        },
    ];
    const shareAction: ToolbarButtonAction | null = owesYou
        ? {
              icon: "square.and.arrow.up",
              id: "share",
              label: t("debts.send.action", { name: account.name }),
              onPress: share,
          }
        : null;

    return (
        <>
            <ScreenChrome>
                <Stack.Toolbar placement="right">
                    {shareAction === null ? null : (
                        <Stack.Toolbar.Button accessibilityLabel={shareAction.label} onPress={shareAction.onPress}>
                            <Stack.Toolbar.Icon {...toolbarIcon("share")} />
                        </Stack.Toolbar.Button>
                    )}
                    <Stack.Toolbar.Menu accessibilityLabel={t("debts.a11y.more")}>
                        <Stack.Toolbar.Icon {...toolbarIcon("more")} />
                        {stackMenuActions(actions)}
                    </Stack.Toolbar.Menu>
                </Stack.Toolbar>
            </ScreenChrome>
            <DetailActions
                actions={shareAction === null ? [] : [shareAction]}
                menu={{ actions, label: t("debts.a11y.more") }}
            />
            {interest.dialog}
            {rename.dialog}
        </>
    );
}
