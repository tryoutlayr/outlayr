import Add01Icon from "@hugeicons/core-free-icons/Add01Icon";
import Archive02Icon from "@hugeicons/core-free-icons/Archive02Icon";
import ArrowDataTransferHorizontalIcon from "@hugeicons/core-free-icons/ArrowDataTransferHorizontalIcon";
import ArrowUpRight01Icon from "@hugeicons/core-free-icons/ArrowUpRight01Icon";
import MagicWand01Icon from "@hugeicons/core-free-icons/MagicWand01Icon";
import PencilEdit02Icon from "@hugeicons/core-free-icons/PencilEdit02Icon";
import Tick02Icon from "@hugeicons/core-free-icons/Tick02Icon";
import { useNavigate } from "@tanstack/react-router";
import { useIntlayer } from "react-intlayer";

import { BudgetsIcon, TransactionsIcon } from "#nav-icons";
import { useAccountFlows } from "@/components/dashboard/accounts/flows";
import type { AccountFlow } from "@/components/dashboard/accounts/flows";
import { foldFees } from "@/components/dashboard/home/rows";
import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { useDisplayFormat } from "@/lib/ledger-settings";
import { viewTransition } from "@/lib/motion";

import { paletteAccounts } from "./accounts";
import { matching, PaletteList, rowIcon } from "./list";
import { usePalette } from "./pages";

export function AccountPage({ id }: { id: string }) {
    const { close, leave, query } = usePalette();
    const { ledger } = useDashboard();
    const { money } = useDisplayFormat();
    const flows = useAccountFlows();
    const navigate = useNavigate();
    const copy = useIntlayer("dashboard-palette");
    const { palette: shell } = useIntlayer("dashboard-shell");
    const { actions, flows: words } = useIntlayer("dashboard-accounts");
    const account = paletteAccounts(ledger).find((each) => each.id === id);
    const opens = (flow: AccountFlow) => () => {
        close();
        flows.open(flow);
    };
    return (
        <PaletteList
            groups={matching(
                account === undefined
                    ? []
                    : [
                          {
                              aside: money(account.balance, ledger.currency),
                              heading: account.name,
                              key: "account",
                              rows: [
                                  {
                                      icon: rowIcon(ArrowUpRight01Icon),
                                      label: shell.open.value,
                                      run: () => {
                                          leave(() => {
                                              void navigate({
                                                  params: { accountId: id },
                                                  to: "/accounts/$accountId",
                                                  viewTransition: viewTransition("push-left"),
                                              });
                                          });
                                      },
                                      value: "account-open",
                                      verb: "go",
                                  },
                                  {
                                      icon: rowIcon(Add01Icon),
                                      label: copy.addEntryHere.value,
                                      run: opens({ accountId: id, kind: "entry" }),
                                      value: "account-entry",
                                  },
                                  {
                                      icon: rowIcon(ArrowDataTransferHorizontalIcon),
                                      label: shell.addTransfer.value,
                                      run: opens({ accountId: id, kind: "transfer" }),
                                      value: "account-transfer",
                                  },
                                  {
                                      icon: rowIcon(Tick02Icon),
                                      label: actions.check.value,
                                      run: opens({ accountId: id, kind: "check" }),
                                      value: "account-check",
                                  },
                                  {
                                      icon: rowIcon(PencilEdit02Icon),
                                      label: copy.edit.value,
                                      run: opens({ accountId: id, kind: "edit" }),
                                      value: "account-edit",
                                  },
                                  {
                                      icon: rowIcon(Archive02Icon),
                                      label: words.archive.value,
                                      run: opens({ accountId: id, kind: "archive" }),
                                      value: "account-archive",
                                  },
                              ],
                          },
                      ],
                query
            )}
        />
    );
}

export function CategoryPage({ id }: { id: string }) {
    const { leave, query } = usePalette();
    const { ledger } = useDashboard();
    const navigate = useNavigate();
    const copy = useIntlayer("dashboard-palette");
    return (
        <PaletteList
            groups={matching(
                [
                    {
                        heading: copy.category,
                        key: "category",
                        rows: [
                            {
                                icon: rowIcon(TransactionsIcon),
                                label: copy.seeEntries.value,
                                run: () => {
                                    leave(() => {
                                        void navigate({
                                            search: (prev) => ({ accounts: prev.accounts, category: id }),
                                            to: "/transactions",
                                        });
                                    });
                                },
                                value: "category-entries",
                                verb: "go",
                            },
                            ...(ledger.budgetTargets.has(id)
                                ? [
                                      {
                                          icon: rowIcon(BudgetsIcon),
                                          label: copy.viewBudget.value,
                                          run: () => {
                                              leave(() => {
                                                  void navigate({
                                                      params: { categoryId: id },
                                                      to: "/budgets/$categoryId",
                                                      viewTransition: viewTransition("push-left"),
                                                  });
                                              });
                                          },
                                          value: "category-budget",
                                          verb: "go" as const,
                                      },
                                  ]
                                : []),
                        ],
                    },
                ],
                query
            )}
        />
    );
}

export function MerchantPage({ name }: { name: string }) {
    const { close, createRule, leave, query } = usePalette();
    const { ledger } = useDashboard();
    const navigate = useNavigate();
    const copy = useIntlayer("dashboard-palette");
    const { bulk } = useIntlayer("dashboard-transactions");
    return (
        <PaletteList
            groups={matching(
                [
                    {
                        heading: copy.merchant,
                        key: "merchant",
                        rows: [
                            {
                                icon: rowIcon(TransactionsIcon),
                                label: copy.seeEntries.value,
                                run: () => {
                                    leave(() => {
                                        void navigate({
                                            search: (prev) => ({ accounts: prev.accounts, q: name }),
                                            to: "/transactions",
                                        });
                                    });
                                },
                                value: "merchant-entries",
                                verb: "go",
                            },
                            {
                                icon: rowIcon(MagicWand01Icon),
                                label: bulk.createRule.value,
                                run: () => {
                                    const key = name.toLocaleLowerCase();
                                    close();
                                    createRule(
                                        foldFees(
                                            ledger.rows.filter(
                                                (row) =>
                                                    row.feeFor === null && row.note.trim().toLocaleLowerCase() === key
                                            )
                                        )
                                    );
                                },
                                value: "merchant-rule",
                            },
                        ],
                    },
                ],
                query
            )}
        />
    );
}
