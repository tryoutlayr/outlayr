import { writtenBalanceGaps } from "@outlayr/importer/plan";
import type { AccountTarget, AccountGroup, AccountView, ImportChoices } from "@outlayr/importer/types";
import { Button } from "panelui-web/button";
import { Table } from "panelui-web/table";
import type { ReactNode } from "react";
import { useIntlayer } from "react-intlayer";

import { Cell, DataTable } from "@/components/dashboard/accounts/accounts-ui";
import { LookTile } from "@/components/ledger/tiles";
import { Pick } from "@/components/ui/pick";
import type { PickGroup } from "@/components/ui/pick";
import { useDisplayFormat } from "@/lib/ledger-settings";

import { Card, ImportPage } from "../parts";
import { fill, IMPORT_APP_NAMES, planOf, planSize } from "./model";
import type { Draft } from "./model";
import { AppContextStrip, AppImportBar } from "./parts";

const GROUPS: readonly AccountGroup[] = ["open", "hidden", "deleted"];

const TU_CAJA_CURRENCIES = ["VES", "USD", "EUR", "COP"] as const;

interface Props {
    draft: Draft;
    onAccountDestination: (uid: string, currency: string | null, target: AccountTarget) => void;
    onBack: () => void;
    onChoices: (choices: ImportChoices) => void;
}

const valueOf = (target: AccountTarget | undefined) => {
    switch (target?.kind) {
        case "existing": {
            return target.accountId;
        }
        case "merge": {
            return target.intoUid;
        }
        case "new": {
            return target.accountKind === "liability" ? "liability" : "asset";
        }
        case "skip": {
            return "skip";
        }
        default: {
            return null;
        }
    }
};

/** Tu Caja's new accounts are offered by currency, so an asset target reads as the currency it resolved. */
const tuCajaValueOf = (target: AccountTarget | undefined, view: AccountView) => {
    switch (target?.kind) {
        case "existing": {
            return target.accountId;
        }
        case "merge": {
            return target.intoUid;
        }
        case "new": {
            return target.accountKind === "liability" ? "liability" : view.currency;
        }
        case "skip": {
            return "skip";
        }
        default: {
            return null;
        }
    }
};

const accountNameOf = (draft: Draft, id: string) =>
    draft.analysis.accounts.find((account) => account.uid === id)?.title ??
    draft.ledger.accounts.find((account) => account.id === id)?.name;

/** A resolved value that its menu does not hold still shows where the row goes. */
const accountFallback = (draft: Draft, target: AccountTarget | undefined, view: AccountView) => {
    if (target?.kind === "merge") {
        return accountNameOf(draft, target.intoUid);
    }
    if (target?.kind === "existing") {
        return accountNameOf(draft, target.accountId);
    }
    if (target?.kind === "new" && target.accountKind !== "liability") {
        return view.currency;
    }
    return undefined;
};

interface Choice {
    actions: Readonly<Record<string, () => void>>;
    fallbackLabel?: string;
    groups: readonly PickGroup[];
    value: string | null;
}

function SummaryRow({ label, tone = "", value }: { label: ReactNode; tone?: string; value: ReactNode }) {
    return (
        <div className="text-app-label flex min-h-9 items-center gap-3 border-b px-4 last:border-0">
            <span className="text-muted-foreground min-w-0 flex-1 wrap-break-word">{label}</span>
            <span className={`dash-figure flex-none whitespace-nowrap ${tone}`}>{value}</span>
        </div>
    );
}

export function Accounts({ draft, onAccountDestination, onBack, onChoices }: Props) {
    const { money } = useDisplayFormat();
    const {
        accounts: copy,
        balances: balanceCopy,
        bar,
        overview,
        shell,
        uncategorized: uncat,
    } = useIntlayer("dashboard-import-app");
    const { history } = useIntlayer("dashboard-import");
    const app = IMPORT_APP_NAMES[draft.app];
    const groupTitle = { deleted: copy.groupDeleted, hidden: copy.groupHidden, open: copy.groupOpen };
    const plan = planOf(draft);
    const entries = planSize(plan);
    const uncategorized = draft.analysis.uncategorized.expense + draft.analysis.uncategorized.income;
    const targets = Object.values(draft.choices.categories).filter((target) => target.kind !== "skip");
    const budgets = Object.values(draft.choices.budgets).filter(Boolean).length;
    const gaps = writtenBalanceGaps(draft.snapshot, draft.analysis, draft.choices, draft.ledger);
    const balances = plan.accounts.filter((account) => account.expectedBalance !== null);
    const choiceOf = (view: AccountView): Choice => {
        const target = draft.choices.accounts[view.uid];
        const actions: Record<string, () => void> = {};
        const set = (next: AccountTarget) =>
            onChoices({ ...draft.choices, accounts: { ...draft.choices.accounts, [view.uid]: next } });
        if (draft.app === "tuCaja") {
            const resolved = !draft.unresolvedAccounts.includes(view.uid);
            const groups: PickGroup[] = [
                ...(draft.ledger.accounts.length > 0
                    ? [
                          {
                              label: copy.already.value,
                              options: draft.ledger.accounts.map((account) => {
                                  actions[account.id] = () =>
                                      onAccountDestination(view.uid, account.currency, {
                                          accountId: account.id,
                                          kind: "existing",
                                      });
                                  return { label: account.name, secondary: account.currency, value: account.id };
                              }),
                          },
                      ]
                    : []),
                {
                    label: copy.newIn.value,
                    options: TU_CAJA_CURRENCIES.map((currency) => {
                        actions[currency] = () =>
                            onAccountDestination(view.uid, currency, { accountKind: "asset", kind: "new" });
                        return { label: copy.currency[currency].value, secondary: currency, value: currency };
                    }),
                },
                // Left out, an account's entries still come in, so they need its currency first.
                ...(resolved
                    ? [
                          {
                              label: copy.other.value,
                              options: [
                                  {
                                      label: copy.asCard.value,
                                      value: "liability",
                                  },
                                  {
                                      label: copy.leave.value,
                                      value: "skip",
                                  },
                              ],
                          },
                      ]
                    : []),
            ];
            actions.liability = () => onAccountDestination(view.uid, null, { accountKind: "liability", kind: "new" });
            actions.skip = () => onAccountDestination(view.uid, null, { kind: "skip" });
            const value = tuCajaValueOf(target, view);
            return {
                actions,
                fallbackLabel: accountFallback(draft, target, view),
                groups,
                value,
            };
        }
        const sameCurrency = draft.ledger.accounts.filter((account) => account.currency === view.currency);
        const others = draft.analysis.accounts.filter(
            (other) =>
                other.uid !== view.uid &&
                other.currency === view.currency &&
                draft.choices.accounts[other.uid]?.kind === "new"
        );
        const groups: PickGroup[] = [
            {
                label: copy.bring.value,
                options: [
                    { label: copy.asNew.value, value: "asset" },
                    { label: copy.asCard.value, value: "liability" },
                ],
            },
            ...(sameCurrency.length > 0
                ? [
                      {
                          label: copy.already.value,
                          options: sameCurrency.map((account) => {
                              actions[account.id] = () => set({ accountId: account.id, kind: "existing" });
                              return { label: account.name, value: account.id };
                          }),
                      },
                  ]
                : []),
            ...(others.length > 0
                ? [
                      {
                          label: copy.join.value,
                          options: others.map((other) => {
                              actions[other.uid] = () => set({ intoUid: other.uid, kind: "merge" });
                              return { label: other.title, value: other.uid };
                          }),
                      },
                  ]
                : []),
            {
                label: copy.other.value,
                options: [{ label: copy.leave.value, value: "skip" }],
            },
        ];
        actions.asset = () => set({ accountKind: "asset", kind: "new" });
        actions.liability = () => set({ accountKind: "liability", kind: "new" });
        actions.skip = () => set({ kind: "skip" });
        return {
            actions,
            fallbackLabel: accountFallback(draft, target, view),
            groups,
            value: valueOf(target),
        };
    };

    return (
        <ImportPage>
            <AppImportBar onBack={onBack} title={copy.title}>
                <Button onClick={onBack}>{bar.done}</Button>
            </AppImportBar>
            <AppContextStrip
                name={draft.name}
                note={draft.unresolvedAccounts.length > 0 ? copy.chooseDestination.value : undefined}
                source={draft.app}
            />
            <div className="mt-4 grid min-w-0 items-start gap-4 @4xl:grid-cols-[minmax(0,1fr)_320px]">
                <div className="flex min-w-0 flex-col gap-4">
                    {GROUPS.map((group) => {
                        const rows = draft.analysis.accounts.filter((account) => account.group === group);
                        return rows.length === 0 ? null : (
                            <Card key={group} title={fill(groupTitle[group].value, { app })}>
                                <DataTable
                                    head={[copy.title, copy.entries, fill(copy.inMm.value, { app }), copy.goesTo]}
                                    numbers={2}
                                    phoneHidden={[2, 3]}
                                >
                                    {rows.map((view) => {
                                        const unresolved = draft.unresolvedAccounts.includes(view.uid);
                                        const choice = choiceOf(view);
                                        return (
                                            <Table.Row key={view.uid}>
                                                <Cell className="whitespace-normal! sm:w-1/3">
                                                    <span className="flex min-w-0 items-center gap-2.5">
                                                        <LookTile
                                                            look={{ color: view.color, emoji: null, icon: view.icon }}
                                                        />
                                                        <span className="min-w-0 wrap-anywhere">{view.title}</span>
                                                    </span>
                                                </Cell>
                                                <Cell className="text-muted-foreground" figure>
                                                    {view.entryCount.toLocaleString()}
                                                </Cell>
                                                <Cell figure>
                                                    {unresolved || view.balance === null
                                                        ? ""
                                                        : money(view.balance, view.currency)}
                                                </Cell>
                                                <Cell className="w-[55%] sm:w-56 sm:min-w-52">
                                                    <Pick
                                                        className="h-auto! min-h-8 whitespace-normal! [&_span]:wrap-anywhere [&_span]:whitespace-normal!"
                                                        fallbackLabel={choice.fallbackLabel}
                                                        groups={choice.groups}
                                                        invalid={unresolved}
                                                        onPick={(value) => choice.actions[value]?.()}
                                                        placeholder={copy.chooseDestination.value}
                                                        value={choice.value}
                                                    />
                                                </Cell>
                                            </Table.Row>
                                        );
                                    })}
                                </DataTable>
                            </Card>
                        );
                    })}
                    <p className="text-muted-foreground text-app-label leading-5">
                        {draft.app === "tuCaja" ? copy.noteTuCaja : fill(copy.note.value, { app })}
                    </p>
                </div>
                <div className="flex min-w-0 flex-col gap-4">
                    <Card title={shell.thisImport}>
                        <SummaryRow label={shell.railEntries} value={entries.toLocaleString()} />
                        <SummaryRow label={overview.accounts} value={draft.analysis.accounts.length.toLocaleString()} />
                        <SummaryRow label={overview.categories} value={targets.length.toLocaleString()} />
                        <SummaryRow label={uncat.title} value={uncategorized.toLocaleString()} />
                        <SummaryRow label={overview.budgets} value={budgets.toLocaleString()} />
                    </Card>
                    {balances.length > 0 || gaps.length > 0 ? (
                        <Card
                            footer={
                                gaps.length ? (
                                    <span className="text-muted-foreground">{balanceCopy.note}</span>
                                ) : undefined
                            }
                            title={history.balanceCheck}
                        >
                            {balances.map((account) =>
                                account.expectedBalance === null ? null : (
                                    <SummaryRow
                                        key={account.key}
                                        label={account.name}
                                        value={money(account.expectedBalance, account.currency)}
                                    />
                                )
                            )}
                            {gaps.map((gap) => (
                                <SummaryRow
                                    key={gap.accountUid}
                                    label={
                                        <>
                                            {
                                                draft.analysis.accounts.find(
                                                    (account) => account.uid === gap.accountUid
                                                )?.title
                                            }{" "}
                                            · {balanceCopy.off}
                                        </>
                                    }
                                    tone="text-app-warn"
                                    value={money(gap.stored - gap.computed, gap.currency, "always")}
                                />
                            ))}
                        </Card>
                    ) : null}
                </div>
            </div>
        </ImportPage>
    );
}
