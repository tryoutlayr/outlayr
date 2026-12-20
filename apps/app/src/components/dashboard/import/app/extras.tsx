import type { ImportChoices, StartChoice } from "@outlayr/importer/types";
import type { ReactNode } from "react";
import { useIntlayer } from "react-intlayer";

import { useDateFormat, useMonthYear } from "@/components/dashboard/home/format";
import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { Checkbox } from "@/components/ui/checkbox";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useDisplayFormat } from "@/lib/ledger-settings";
import { cn } from "@/lib/utils";

import { accountOf, balanceCheck, fill, IMPORT_APP_NAMES, overlapRows, planOf, spentThisMonth } from "./model";
import type { Draft } from "./model";
import {
    AppScreen,
    BarButton,
    DraftRail,
    LineRow,
    Notice,
    RadioRow,
    RadioRows,
    ScreenTitle,
    SectionHead,
    StepNote,
    TABLE_BODY,
    TD,
    TH,
} from "./parts";

const PAIR_ROWS = 8;
const diffTone = (diff: number) => {
    if (diff > 0) {
        return "text-app-income";
    }
    if (diff < 0) {
        return "text-app-danger-text";
    }
    return "";
};
const START_KINDS = ["cutoff", "skipMatches", "all"] as const;
const startKind = (value: string): StartChoice["kind"] => START_KINDS.find((kind) => kind === value) ?? "all";

interface Props {
    draft: Draft;
    onBack: () => void;
    onChoices: (choices: ImportChoices) => void;
}

function subBar({
    app,
    backLabel,
    onBack,
    title,
}: {
    app: string;
    backLabel: ReactNode;
    onBack: () => void;
    title: ReactNode;
}) {
    return {
        actions: (
            <BarButton onClick={onBack} variant="outline">
                {backLabel}
            </BarButton>
        ),
        onBack,
        phoneTitle: title,
        title: app,
    };
}

export function Uncategorized({ draft, onBack, onChoices }: Props) {
    const { money } = useDisplayFormat();
    const { bar, uncategorized: copy, overview } = useIntlayer("dashboard-import-app");
    const date = useDateFormat();
    const { analysis, choices } = draft;
    const app = IMPORT_APP_NAMES[draft.app];
    const { pairs } = analysis.uncategorized;
    const total = analysis.uncategorized.expense + analysis.uncategorized.income;
    const rest = total - pairs.length * 2;
    const shownPairs = pairs.slice(0, PAIR_ROWS);
    return (
        <AppScreen
            bar={subBar({ app, backLabel: bar.done, onBack, title: copy.title })}
            rail={<DraftRail draft={draft} pageTitle={copy.title.value} />}
        >
            <ScreenTitle className="hidden @min-[56rem]:block">{copy.title}</ScreenTitle>
            {pairs.length > 0 ? (
                <div className="min-w-0">
                    <SectionHead
                        title={fill((pairs.length === 1 ? overview.pairsOne : overview.pairsOther).value, {
                            n: pairs.length,
                        })}
                    />
                    <RadioRows
                        name="mm-pairs"
                        onValue={(next) => onChoices({ ...choices, pairsAsTransfers: next === "transfers" })}
                        value={choices.pairsAsTransfers ? "transfers" : "alike"}
                    >
                        <RadioRow hint={copy.pairsHint} value="transfers">
                            {copy.makeTransfers}
                        </RadioRow>
                        <RadioRow hint={copy.treatAlikeHint} value="alike">
                            {copy.treatAlike}
                        </RadioRow>
                    </RadioRows>
                    <div className="mt-4 hidden @min-[44rem]:block">
                        <Table>
                            <TableHeader>
                                <TableRow className="hover:bg-transparent">
                                    <TableHead className={cn(TH, "w-[22%]")}>{copy.date}</TableHead>
                                    <TableHead className={cn(TH, "w-[26%]")}>{copy.from}</TableHead>
                                    <TableHead className={cn(TH, "w-[26%]")}>{copy.to}</TableHead>
                                    <TableHead align="end" className={cn(TH, "w-[26%]")}>
                                        {copy.amount}
                                    </TableHead>
                                </TableRow>
                            </TableHeader>
                            <TableBody className={TABLE_BODY}>
                                {shownPairs.map((pair) => (
                                    <TableRow className="hover:bg-transparent" key={pair.outUid}>
                                        <TableCell className={cn(TD, "dash-figure text-app-label")}>
                                            {date.day(pair.day)}
                                        </TableCell>
                                        <TableCell className={TD}>
                                            {accountOf(draft, pair.fromAccountUid)?.title}
                                        </TableCell>
                                        <TableCell className={TD}>
                                            {accountOf(draft, pair.toAccountUid)?.title}
                                        </TableCell>
                                        <TableCell align="end" className={cn(TD, "dash-figure text-app-label")}>
                                            {money(pair.amount, pair.currency)}
                                        </TableCell>
                                    </TableRow>
                                ))}
                            </TableBody>
                        </Table>
                    </div>
                    <ul className="@min-[44rem]:hidden">
                        {shownPairs.map((pair) => (
                            <li className="border-app-rule border-b px-3 py-2.5" key={pair.outUid}>
                                <div className="flex items-baseline justify-between gap-3">
                                    <span className="dash-figure text-app-label">{date.day(pair.day)}</span>
                                    <span className="dash-figure text-app-label">
                                        {money(pair.amount, pair.currency)}
                                    </span>
                                </div>
                                <div className="text-muted-foreground text-app-label mt-1 wrap-anywhere">
                                    {accountOf(draft, pair.fromAccountUid)?.title} →{" "}
                                    {accountOf(draft, pair.toAccountUid)?.title}
                                </div>
                            </li>
                        ))}
                    </ul>
                    {pairs.length > PAIR_ROWS ? (
                        <p className="text-muted-foreground text-app-label px-3 py-3">
                            {fill(copy.more.value, { n: pairs.length - PAIR_ROWS })}
                        </p>
                    ) : null}
                </div>
            ) : null}
            {rest > 0 || pairs.length === 0 ? (
                <div className={pairs.length > 0 ? "mt-6 min-w-0" : "min-w-0"}>
                    <SectionHead
                        title={pairs.length > 0 ? fill(copy.rest.value, { n: rest.toLocaleString() }) : copy.title}
                    />
                    <RadioRows
                        name="mm-uncategorized"
                        onValue={(next) =>
                            onChoices({ ...choices, uncategorized: next === "leave" ? "leave" : "other" })
                        }
                        value={choices.uncategorized === "leave" ? "leave" : "other"}
                    >
                        <RadioRow hint={copy.leaveHint} value="leave">
                            {copy.leave}
                        </RadioRow>
                        <RadioRow hint={copy.otherHint} value="other">
                            {copy.other}
                        </RadioRow>
                    </RadioRows>
                </div>
            ) : null}
        </AppScreen>
    );
}

export function Budgets({ draft, onBack, onChoices }: Props) {
    const { money } = useDisplayFormat();
    const { bar, budgets: copy } = useIntlayer("dashboard-import-app");
    const date = useDateFormat();
    const monthYear = useMonthYear();
    const { analysis, choices, snapshot } = draft;
    const { ledger } = useDashboard();
    const app = IMPORT_APP_NAMES[draft.app];
    const spent = spentThisMonth(draft, ledger.today);
    const rows = analysis.categories.filter(
        (view) => view.limit !== null && choices.categories[view.uid]?.kind !== "skip"
    );
    const monthKey = ledger.today.slice(0, 7);
    const brought = planOf(draft).budgets;
    const broughtTotal = brought.reduce((sum, budget) => sum + budget.amount, 0);
    const currency = snapshot.defaultCurrency;
    const totalLabel = fill(copy.total.value, {
        amount: money(broughtTotal, currency),
        n: brought.length,
    });
    return (
        <AppScreen
            bar={subBar({ app, backLabel: bar.done, onBack, title: copy.title })}
            rail={<DraftRail draft={draft} pageTitle={copy.title.value} />}
        >
            <ScreenTitle className="hidden @min-[56rem]:block">{copy.title}</ScreenTitle>
            <SectionHead
                actions={<code className="dash-figure text-app-label">{totalLabel}</code>}
                title={monthYear(monthKey)}
            />
            <div className="hidden @min-[44rem]:block">
                <Table>
                    <TableHeader>
                        <TableRow className="hover:bg-transparent">
                            <TableHead className={cn(TH, "w-[32%]")}>{copy.category}</TableHead>
                            <TableHead className={cn(TH, "w-[22%]")}>{copy.spent}</TableHead>
                            <TableHead className={cn(TH, "w-[14%]")}>{copy.used}</TableHead>
                            <TableHead align="end" className={cn(TH, "w-[18%]")}>
                                {copy.limit}
                            </TableHead>
                            <TableHead className={cn(TH, "w-[14%] text-end")}>{copy.bring}</TableHead>
                        </TableRow>
                    </TableHeader>
                    <TableBody className={TABLE_BODY}>
                        {rows.map((view) => {
                            const used = spent.get(view.uid) ?? 0;
                            const limit = view.limit ?? 0;
                            const percent = limit > 0 ? Math.round((used / limit) * 100) : 0;
                            return (
                                <TableRow className="hover:bg-transparent" key={view.uid}>
                                    <TableCell className={cn(TD, "font-medium wrap-anywhere")}>{view.title}</TableCell>
                                    <TableCell className={cn(TD, "dash-figure text-app-danger-text text-app-label")}>
                                        {money(used === 0 ? 0 : -used, currency)}
                                    </TableCell>
                                    <TableCell className={cn(TD, "dash-figure text-app-label")}>{percent}%</TableCell>
                                    <TableCell align="end" className={cn(TD, "dash-figure text-app-label")}>
                                        {money(limit, currency)}
                                    </TableCell>
                                    <TableCell className={cn(TD, "text-end")}>
                                        <Checkbox
                                            checked={choices.budgets[view.uid] === true}
                                            className="after:-inset-3.5"
                                            label={copy.bring.value}
                                            onCheckedChange={(next) =>
                                                onChoices({
                                                    ...choices,
                                                    budgets: { ...choices.budgets, [view.uid]: next === true },
                                                })
                                            }
                                        />
                                    </TableCell>
                                </TableRow>
                            );
                        })}
                    </TableBody>
                </Table>
            </div>
            <ul className="@min-[44rem]:hidden">
                {rows.map((view) => {
                    const used = spent.get(view.uid) ?? 0;
                    const limit = view.limit ?? 0;
                    const percent = limit > 0 ? Math.round((used / limit) * 100) : 0;
                    return (
                        <li
                            className="border-app-rule flex min-h-[64px] items-center gap-3 border-b px-3 py-2.5"
                            key={view.uid}
                        >
                            <span className="min-w-0 flex-1">
                                <b className="text-app-body block font-medium wrap-anywhere">{view.title}</b>
                                <small className="text-muted-foreground text-app-caption block">
                                    <span className="dash-figure">{money(used === 0 ? 0 : -used, currency)}</span> ·{" "}
                                    {percent}% · <span className="dash-figure">{money(limit, currency)}</span>
                                </small>
                            </span>
                            <Checkbox
                                checked={choices.budgets[view.uid] === true}
                                className="after:-inset-3.5"
                                label={copy.bring.value}
                                onCheckedChange={(next) =>
                                    onChoices({
                                        ...choices,
                                        budgets: { ...choices.budgets, [view.uid]: next === true },
                                    })
                                }
                            />
                        </li>
                    );
                })}
            </ul>
            <StepNote className="mt-4">{fill(copy.hint.value, { month: date.month(monthKey) })}</StepNote>
        </AppScreen>
    );
}

export function Balances({ draft, onBack, onChoices }: Props) {
    const { money } = useDisplayFormat();
    const { bar, balances: copy, done } = useIntlayer("dashboard-import-app");
    const { choices } = draft;
    const app = IMPORT_APP_NAMES[draft.app];
    const balance = balanceCheck(draft);
    const { gaps, matching } = balance;
    const differsTitle =
        gaps.length === 1
            ? fill(copy.differsOne.value, { n: gaps.length })
            : fill(copy.differsOther.value, { n: gaps.length });
    return (
        <AppScreen
            bar={subBar({ app, backLabel: bar.done, onBack, title: copy.title })}
            rail={<DraftRail draft={draft} pageTitle={copy.title.value} />}
        >
            <ScreenTitle className="hidden @min-[56rem]:block">{copy.title}</ScreenTitle>
            {balance.compared.length === 0 ? (
                <Notice detail={fill(done.noCheck.value, { app })} title={done.noCheckTitle} />
            ) : (
                <>
                    <SectionHead title={gaps.length > 0 ? differsTitle : copy.allMatch} />
                    {gaps.length > 0 ? (
                        <>
                            <div className="hidden @min-[44rem]:block">
                                <Table>
                                    <TableHeader>
                                        <TableRow className="hover:bg-transparent">
                                            <TableHead className={cn(TH, "w-[24%]")}>{copy.account}</TableHead>
                                            <TableHead className={cn(TH, "w-[18%]")}>
                                                {fill(copy.shows.value, { app })}
                                            </TableHead>
                                            <TableHead className={cn(TH, "w-[22%]")}>{copy.adds}</TableHead>
                                            <TableHead className={cn(TH, "w-[16%]")}>{copy.off}</TableHead>
                                            <TableHead className={cn(TH, "w-[12%] text-end")}>{copy.match}</TableHead>
                                        </TableRow>
                                    </TableHeader>
                                    <TableBody className={TABLE_BODY}>
                                        {gaps.map((gap) => {
                                            const view = accountOf(draft, gap.accountUid);
                                            const diff = gap.stored - gap.computed;
                                            return (
                                                <TableRow className="hover:bg-transparent" key={gap.accountUid}>
                                                    <TableCell className={cn(TD, "font-medium wrap-anywhere")}>
                                                        {view?.title}
                                                    </TableCell>
                                                    <TableCell className={cn(TD, "dash-figure text-app-label")}>
                                                        {money(gap.stored, gap.currency)}
                                                    </TableCell>
                                                    <TableCell className={cn(TD, "dash-figure text-app-label")}>
                                                        {money(gap.computed, gap.currency)}
                                                    </TableCell>
                                                    <TableCell
                                                        className={cn(TD, "dash-figure text-app-label", diffTone(diff))}
                                                    >
                                                        {money(diff, gap.currency, "always")}
                                                    </TableCell>
                                                    <TableCell className={cn(TD, "text-end")}>
                                                        <Checkbox
                                                            checked={choices.matchBalances[gap.accountUid] !== false}
                                                            className="after:-inset-3.5"
                                                            label={copy.match.value}
                                                            onCheckedChange={(next) =>
                                                                onChoices({
                                                                    ...choices,
                                                                    matchBalances: {
                                                                        ...choices.matchBalances,
                                                                        [gap.accountUid]: next === true,
                                                                    },
                                                                })
                                                            }
                                                        />
                                                    </TableCell>
                                                </TableRow>
                                            );
                                        })}
                                    </TableBody>
                                </Table>
                            </div>
                            <ul className="@min-[44rem]:hidden">
                                {gaps.map((gap) => {
                                    const view = accountOf(draft, gap.accountUid);
                                    const diff = gap.stored - gap.computed;
                                    return (
                                        <li
                                            className="border-app-rule flex min-h-[64px] items-center gap-3 border-b px-3 py-2.5"
                                            key={gap.accountUid}
                                        >
                                            <span className="min-w-0 flex-1">
                                                <b className="text-app-body block font-medium wrap-anywhere">
                                                    {view?.title}
                                                </b>
                                                <small className="text-muted-foreground text-app-caption block">
                                                    <span className="dash-figure">
                                                        {money(gap.stored, gap.currency)}
                                                    </span>{" "}
                                                    →{" "}
                                                    <span className="dash-figure">
                                                        {money(gap.computed, gap.currency)}
                                                    </span>{" "}
                                                    ·{" "}
                                                    <span className="dash-figure">
                                                        {money(diff, gap.currency, "always")}
                                                    </span>
                                                </small>
                                            </span>
                                            <Checkbox
                                                checked={choices.matchBalances[gap.accountUid] !== false}
                                                className="after:-inset-3.5"
                                                label={copy.match.value}
                                                onCheckedChange={(next) =>
                                                    onChoices({
                                                        ...choices,
                                                        matchBalances: {
                                                            ...choices.matchBalances,
                                                            [gap.accountUid]: next === true,
                                                        },
                                                    })
                                                }
                                            />
                                        </li>
                                    );
                                })}
                            </ul>
                            {gaps.map((gap) => {
                                const view = accountOf(draft, gap.accountUid);
                                const name = view?.title ?? "";
                                const diff = gap.stored - gap.computed;
                                const matched = choices.matchBalances[gap.accountUid] !== false;
                                return (
                                    <Notice
                                        detail={
                                            matched
                                                ? fill(copy.matchDetail.value, {
                                                      app,
                                                      shown: money(gap.stored, gap.currency),
                                                  })
                                                : fill(copy.opensZeroDetail.value, {
                                                      shown: money(gap.computed, gap.currency),
                                                  })
                                        }
                                        key={gap.accountUid}
                                        title={
                                            matched
                                                ? fill(copy.opens.value, {
                                                      name,
                                                      opening: money(diff, gap.currency),
                                                  })
                                                : fill(copy.opensZero.value, { name })
                                        }
                                    />
                                );
                            })}
                        </>
                    ) : null}
                    {matching.length > 0 ? (
                        <div className="mt-6 min-w-0">
                            <SectionHead title={copy.matching} />
                            {matching.map((account) => (
                                <LineRow
                                    dense
                                    key={account.key}
                                    title={account.name}
                                    trailing={
                                        account.expectedBalance === null
                                            ? "–"
                                            : money(account.expectedBalance, account.currency)
                                    }
                                />
                            ))}
                        </div>
                    ) : null}
                </>
            )}
        </AppScreen>
    );
}

export function Start({ draft, onChoices, onDone }: Omit<Props, "onBack"> & { onDone: () => void }) {
    const { bar, start: copy } = useIntlayer("dashboard-import-app");
    const date = useDateFormat();
    const { overlap } = draft.analysis;
    if (overlap === null) {
        return null;
    }
    const app = IMPORT_APP_NAMES[draft.app];
    const dayShort = date.day(overlap.outlayrFirstDay);
    const counted = draft.unresolvedAccounts.length === 0;
    const rows = overlapRows(draft);
    const choose = (start: StartChoice) => onChoices({ ...draft.choices, start });
    return (
        <AppScreen
            bar={subBar({ app, backLabel: bar.done, onBack: onDone, title: copy.title })}
            rail={<DraftRail draft={draft} pageTitle={copy.title.value} />}
        >
            <ScreenTitle className="hidden @min-[56rem]:block">{copy.title}</ScreenTitle>
            <SectionHead title={fill(copy.both.value, { day: dayShort })} />
            <RadioRows
                name="app-overlap"
                onValue={(next) => choose({ kind: startKind(next) })}
                value={draft.choices.start.kind}
            >
                <RadioRow hint={copy.cutoffHint} value="cutoff">
                    {fill(copy.cutoff.value, { app, day: dayShort })}
                </RadioRow>
                <RadioRow hint={counted ? copy.skipHint : copy.skipHintPending} value="skipMatches">
                    {copy.skip}
                </RadioRow>
                <RadioRow hint={copy.allHint} value="all">
                    {copy.all}
                </RadioRow>
            </RadioRows>
            <div className="mt-6 min-w-0">
                <SectionHead title={copy.overlap} />
                <div className="hidden @min-[44rem]:block">
                    <Table>
                        <TableHeader>
                            <TableRow className="hover:bg-transparent">
                                <TableHead className={cn(TH, "w-[24%]")}>{copy.date}</TableHead>
                                <TableHead className={cn(TH, "w-[24%]")}>{app}</TableHead>
                                <TableHead className={cn(TH, "w-[26%]")}>{copy.outlayrLabel}</TableHead>
                                <TableHead className={cn(TH, "w-[26%]")}>{copy.same}</TableHead>
                            </TableRow>
                        </TableHeader>
                        <TableBody className={TABLE_BODY}>
                            {rows.map((row) => (
                                <TableRow className="hover:bg-transparent" key={row.day}>
                                    <TableCell className={cn(TD, "dash-figure text-app-label")}>
                                        {date.day(row.day)}
                                    </TableCell>
                                    <TableCell className={cn(TD, "dash-figure text-app-label")}>{row.source}</TableCell>
                                    <TableCell className={cn(TD, "dash-figure text-app-label")}>
                                        {row.outlayr}
                                    </TableCell>
                                    <TableCell className={cn(TD, "dash-figure text-app-label")}>{row.same}</TableCell>
                                </TableRow>
                            ))}
                        </TableBody>
                    </Table>
                </div>
                <ul className="@min-[44rem]:hidden">
                    {rows.map((row) => (
                        <li
                            className="border-app-rule flex min-h-[52px] items-center gap-3 border-b px-3 py-2"
                            key={row.day}
                        >
                            <span className="dash-figure text-app-label flex-1">{date.day(row.day)}</span>
                            <span className="dash-figure text-app-label">
                                {app} {row.source}
                            </span>
                            <span className="dash-figure text-app-label">
                                {copy.outlayrLabel} {row.outlayr}
                            </span>
                            <span className="dash-figure text-app-label">
                                {copy.same} {row.same}
                            </span>
                        </li>
                    ))}
                </ul>
            </div>
            <StepNote>{copy.note}</StepNote>
        </AppScreen>
    );
}
