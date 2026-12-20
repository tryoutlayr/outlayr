import { skipMatchCount } from "@outlayr/importer/plan";
import type { ReactNode } from "react";
import { useIntlayer, useLocale } from "react-intlayer";

import { useDateFormat } from "@/components/dashboard/home/format";
import { Button } from "@/components/ui/button";
import { currencyOptionsFor } from "@/lib/currency-pick";
import { useDisplayFormat } from "@/lib/ledger-settings";

import { fill, IMPORT_APP_NAMES, planOf, planSize, balanceCheck } from "./model";
import type { Draft, Screen } from "./model";
import { ActionBar, AppScreen, BarButton, DraftRail, LineRow, Notice, ScreenTitle, SectionHead } from "./parts";

interface Props {
    draft: Draft;
    onBack: () => void;
    onCancel: () => void;
    onImport: () => void;
    onOpen: (screen: Screen) => void;
}

function SectionBody({ children }: { children: ReactNode }) {
    return <div className="min-w-0">{children}</div>;
}

function NoticeList({
    balance,
    draft,
    onOpen,
}: {
    balance: ReturnType<typeof balanceCheck>;
    draft: Draft;
    onOpen: (screen: Screen) => void;
}) {
    const { money } = useDisplayFormat();
    const { accounts: accountsCopy, overview } = useIntlayer("dashboard-import-app");
    const { analysis } = draft;
    const unresolved = draft.unresolvedAccounts.length;
    const [gap] = balance.gaps;
    const gapAccount = analysis.accounts.find((account) => account.uid === gap?.accountUid);
    const firstUnresolved = analysis.accounts.find((account) => draft.unresolvedAccounts.includes(account.uid));
    return (
        <>
            {gap && balance.gaps.length === 1 ? (
                <Notice
                    action={
                        <Button
                            data-edit="balance-notice"
                            onClick={() => onOpen("balances")}
                            size="sm"
                            type="button"
                            variant="ghost"
                        >
                            {overview.balances}
                        </Button>
                    }
                    detail={overview.offOneDetail}
                    title={fill(overview.offOne.value, {
                        amount: money(Math.abs(gap.stored - gap.computed), gap.currency),
                        name: gapAccount?.title ?? "",
                    })}
                />
            ) : null}
            {balance.gaps.length > 1 ? (
                <Notice
                    action={
                        <Button
                            data-edit="balance-notice"
                            onClick={() => onOpen("balances")}
                            size="sm"
                            type="button"
                            variant="ghost"
                        >
                            {overview.balances}
                        </Button>
                    }
                    detail={fill(overview.offManyDetail.value, { n: balance.gaps.length })}
                    title={overview.offMany}
                />
            ) : null}
            {unresolved > 0 ? (
                <Notice
                    action={
                        <Button
                            data-edit="account-notice"
                            onClick={() => onOpen("accounts")}
                            size="sm"
                            type="button"
                            variant="ghost"
                        >
                            {accountsCopy.title}
                        </Button>
                    }
                    title={
                        unresolved === 1 && firstUnresolved !== undefined
                            ? fill(overview.chooseCurrency.value, { name: firstUnresolved.title })
                            : fill(overview.chooseCurrencyMany.value, { n: unresolved })
                    }
                />
            ) : null}
            {analysis.unreadRowCount > 0 ? (
                <Notice
                    title={fill(
                        (analysis.unreadRowCount === 1 ? overview.unreadSkipOne : overview.unreadSkipOther).value,
                        { n: analysis.unreadRowCount }
                    )}
                />
            ) : null}
        </>
    );
}

export function Overview({ draft, onBack, onCancel, onImport, onOpen }: Props) {
    const { bar, overview, start: startCopy, steps } = useIntlayer("dashboard-import-app");
    const date = useDateFormat();
    const { locale } = useLocale();
    const { analysis, choices } = draft;
    const app = IMPORT_APP_NAMES[draft.app];
    const plan = planOf(draft);
    const count = planSize(plan);
    const unresolved = draft.unresolvedAccounts.length;
    const counted = unresolved === 0;
    const matches = skipMatchCount(draft.snapshot, analysis, choices, draft.ledger);
    const uncategorized = analysis.uncategorized.expense + analysis.uncategorized.income;
    const pairs = analysis.uncategorized.pairs.length;
    const balance = balanceCheck(draft);
    const open = analysis.accounts.filter((account) => account.group === "open").length;
    const hidden = analysis.accounts.filter((account) => account.group === "hidden").length;
    const targets = Object.values(choices.categories).filter((target) => target.kind !== "skip");
    const created = targets.filter((target) => target.kind === "new" || target.kind === "sub").length;
    const budgets = Object.values(choices.budgets).filter(Boolean).length;
    const { defaultCurrency } = draft.snapshot;
    const currencyName = currencyOptionsFor([defaultCurrency], locale)[0]?.label ?? defaultCurrency;
    const dayFull = analysis.overlap ? date.full(analysis.overlap.outlayrFirstDay) : "";
    const accountsDetail =
        hidden > 0
            ? fill(overview.accountsOpenHidden.value, { hidden, open })
            : fill(overview.accountsOpen.value, { open });
    let accountsValue: ReactNode = analysis.accounts.length.toLocaleString();
    if (unresolved > 0) {
        accountsValue = fill(
            (unresolved === 1 ? overview.accountsNeedCurrencyOne : overview.accountsNeedCurrencyOther).value,
            { n: unresolved }
        );
    }
    let startRow: ReactNode;
    if (analysis.overlap === null) {
        startRow = <LineRow detail={overview.noOverlapDetail} title={overview.startingAll} />;
    } else if (choices.start.kind === "cutoff") {
        startRow = (
            <LineRow
                detail={startCopy.cutoffHint}
                onClick={() => onOpen("start")}
                title={fill(startCopy.cutoff.value, {
                    app,
                    day: date.day(analysis.overlap.outlayrFirstDay),
                })}
            />
        );
    } else if (choices.start.kind === "skipMatches") {
        startRow = (
            <LineRow
                detail={fill(startCopy.both.value, { day: dayFull })}
                onClick={() => onOpen("start")}
                title={startCopy.skip}
                trailing={
                    counted
                        ? fill(overview.matchesCount.value, { n: matches.toLocaleString() })
                        : overview.pendingCurrency
                }
            />
        );
    } else {
        startRow = <LineRow detail={startCopy.allHint} onClick={() => onOpen("start")} title={startCopy.all} />;
    }
    const hasNeeds =
        uncategorized > 0 || pairs > 0 || balance.gaps.length > 0 || unresolved > 0 || analysis.unreadRowCount > 0;
    const importLabel =
        count === 1 ? overview.importOne : fill(overview.importCount.value, { count: count.toLocaleString() });
    return (
        <AppScreen
            bar={{
                actions: <BarButton onClick={onCancel}>{bar.cancel}</BarButton>,
                onBack,
                phoneTitle: steps.overview,
                title: app,
            }}
            rail={<DraftRail draft={draft} />}
        >
            <ScreenTitle className="hidden @min-[56rem]:block">{steps.overview}</ScreenTitle>
            <SectionHead title={overview.comingOver} />
            <SectionBody>
                <LineRow
                    detail={accountsDetail}
                    onClick={() => onOpen("accounts")}
                    title={overview.accounts}
                    trailing={accountsValue}
                />
                <LineRow
                    detail={fill(overview.categoriesDetail.value, { created, matched: targets.length - created })}
                    onClick={() => onOpen("categories")}
                    title={overview.categories}
                    trailing={targets.length.toLocaleString()}
                />
                {budgets > 0 ? (
                    <LineRow
                        detail={overview.budgetsDetail}
                        onClick={() => onOpen("budgets")}
                        title={overview.budgets}
                        trailing={budgets.toLocaleString()}
                    />
                ) : null}
                {balance.compared.length > 0 ? (
                    <LineRow
                        detail={fill(overview.balanceDetail.value, { app })}
                        onClick={() => onOpen("balances")}
                        title={overview.balances}
                        trailing={fill(overview.balanceMatch.value, {
                            n: balance.matchCount,
                            total: balance.compared.length,
                        })}
                    />
                ) : null}
                <LineRow detail={currencyName} title={overview.currency} trailing={defaultCurrency} />
                {analysis.currencies.length > 1 ? (
                    <LineRow
                        detail={fill(overview.currenciesDetail.value, {
                            app,
                            list: analysis.currencies.join(", "),
                        })}
                        onClick={() => onOpen("balances")}
                        title={overview.currencies}
                        trailing={analysis.currencies.length.toLocaleString()}
                    />
                ) : null}
            </SectionBody>
            <div className="mt-6">
                <SectionHead title={overview.starting} />
                <SectionBody>{startRow}</SectionBody>
            </div>
            {hasNeeds ? (
                <div className="mt-6">
                    <SectionHead title={overview.needs} />
                    {uncategorized > 0 || pairs > 0 ? (
                        <SectionBody>
                            <LineRow
                                detail={
                                    pairs > 0
                                        ? fill((pairs === 1 ? overview.pairsOne : overview.pairsOther).value, {
                                              n: pairs,
                                          })
                                        : undefined
                                }
                                onClick={() => onOpen("uncategorized")}
                                title={overview.noCategory}
                                trailing={
                                    uncategorized === 1
                                        ? overview.entriesOne
                                        : fill(overview.entries.value, { n: uncategorized.toLocaleString() })
                                }
                            />
                        </SectionBody>
                    ) : null}
                    <NoticeList balance={balance} draft={draft} onOpen={onOpen} />
                </div>
            ) : null}
            <ActionBar
                actions={
                    <Button
                        className="max-sm:min-h-11"
                        disabled={count === 0 || unresolved > 0}
                        onClick={onImport}
                        type="button"
                        variant="default"
                    >
                        {importLabel}
                    </Button>
                }
                meta={
                    <>
                        <span className="hidden @min-[56rem]:inline">{overview.undoBody}</span>
                        <Button
                            className="-ms-3 max-sm:min-h-11 @min-[56rem]:hidden"
                            onClick={onBack}
                            size="sm"
                            type="button"
                            variant="ghost"
                        >
                            {bar.back}
                        </Button>
                    </>
                }
            />
        </AppScreen>
    );
}
