import ArrowLeft01Icon from "@hugeicons/core-free-icons/ArrowLeft01Icon";
import { importCapsPassed } from "@outlayr/importer/pro-caps";
import { countBucket } from "@outlayr/money/count-bucket";
import { captureConsented } from "@outlayr/shared/analytics";
import { Link, useNavigate } from "@tanstack/react-router";
import { useRef, useState } from "react";
import type { ReactNode } from "react";
import { useIntlayer } from "react-intlayer";

import { Glyph } from "@/components/dashboard/accounts/glyph";
import { heldBalance } from "@/components/dashboard/accounts/model";
import { usePresetLabel } from "@/components/dashboard/settings/categories/preset-label";
import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { useLedgerCommitter } from "@/components/dashboard/shell/ledger-committer";
import { Button } from "@/components/ui/button";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useProLocked } from "@/lib/account-state";
import { outlayrLedgerState } from "@/lib/app-import/ledger-state";
import { balanceCheckable, groupKey, readRows, repairRow } from "@/lib/import-file";
import type { FaultyRow, FileRow, StatementCheck } from "@/lib/import-file";
import { planOf } from "@/lib/import-plan";
import type { AccountChoice, PlanRow } from "@/lib/import-plan";
import { importRows } from "@/lib/import-writes";
import { useDisplayFormat } from "@/lib/ledger-settings";
import { openPaywall } from "@/lib/paywall-trigger";

import { DoneBreakdown, DoneFigures, FaultyRows, Notice, NO_FIX } from "./done-summary";
import type { Fix, LatestEntry } from "./done-summary";
import { balanceCheckOf, projectBalance, statementVerdict, totalsByCurrency } from "./done-totals";
import type { SavedRow } from "./done-totals";
import type { Draft } from "./draft";
import { useFileMeta } from "./file-meta";
import { fileLabel, importable, useAccountCurrency } from "./file-review";
import { useRecordDay, useSeeEntries } from "./history";
import { useImportSteps } from "./import-steps";
import { useFileModel } from "./model";
import type { FileModel, ModelRow } from "./model";
import { useNotionAllowed } from "./notion";
import { ImportBar, ImportPage, SOURCE_ICON } from "./parts";
import { pendingOf } from "./pending";
import type { Pending } from "./pending";
import { rememberedProjection } from "./projection-cache";
import { Rail } from "./rail";
import type { RailBalance, RailFact } from "./rail";
import { attemptedRepair, markInFlight, repairDestination } from "./repair";
import { ReviewTable } from "./review-table";
import { useImportHistory, undoable } from "./store";
import type { ImportRecord } from "./store";
import { UndoDialog, useDraftStore, useImportStore } from "./undo";

export interface Finished {
    /** Where a retried row goes, by the file's account text, as the first write sent its siblings. */
    accountOf: ReadonlyMap<string, string | null>;
    /** What review chose per account-column value, so a retried row on a skipped account stays out. */
    accountChoices: ReadonlyMap<string, AccountChoice>;
    /** Whether the statement and every row share the destination account's currency. */
    balanceCheck: boolean;
    /** And which category, by the merchant or category group the row belongs to. */
    categoryOf: ReadonlyMap<string, string | null>;
    draft: Draft;
    faulty: readonly FaultyRow[];
    recordId: string;
    statement: StatementCheck | null;
}

const ACCOUNT_COLUMN_NONE = "";
const nowMs = () => Date.now();

const sumTotals = (rows: readonly { amount: number; income: boolean }[]) => ({
    in: rows.filter((row) => row.income).reduce((sum, row) => sum + row.amount, 0),
    inCount: rows.filter((row) => row.income).length,
    out: rows.filter((row) => !row.income).reduce((sum, row) => sum + row.amount, 0),
    outCount: rows.filter((row) => !row.income).length,
});

/** Writes the ticked rows in one commit; the ledger shows them at once and the record lands once they're saved. */
export function useRunImport() {
    const { ledger } = useDashboard();
    const committer = useLedgerCommitter();
    const records = useImportStore();
    const drafts = useDraftStore();
    const currencyOf = useAccountCurrency();
    const notionAllowed = useNotionAllowed();
    const locked = useProLocked();
    const presetLabel = usePresetLabel();
    return (
        draft: Draft,
        model: FileModel,
        on: {
            capped: () => void;
            failed: (reason: "commit" | "storage") => void;
            saved: (finished: Finished) => void;
        },
        pending?: Pending
    ) => {
        if (draft.source === "notion" && !notionAllowed) {
            return;
        }
        const rows = importable(model);
        const intoAccountId = draft.targets.includes("account") ? null : draft.intoAccountId;
        const statementRows = model.rows.filter((row) => row.balance !== null);
        const accountChoices = new Map(model.accounts.map((account) => [account.value, account.choice]));
        const at = pending?.at ?? Date.now();
        const made = pending
            ? {
                  // The attempt's own rows and ids, so a batch already in the ledger is not written twice.
                  entryOf: new Map(pending.entryOf.map(({ id, index }) => [index, id])),
                  plan: pending.plan,
              }
            : planOf({
                  accounts: accountChoices,
                  intoAccountId: draft.intoAccountId,
                  newId: () => crypto.randomUUID(),
                  rows,
              });
        const { entryOf, plan } = made;
        if (!pending && locked && importCapsPassed(plan, outlayrLedgerState(ledger, presetLabel)).length > 0) {
            on.capped();
            openPaywall("import");
            return;
        }
        // A replay trusts the attempt's own context: the ledger now holds batch 1, so recomputing would read
        // landed rows as duplicates and leave a repair with no category.
        let accountOf: ReadonlyMap<string, string | null>;
        let balanceCheck: boolean;
        let categoryOf: ReadonlyMap<string, string | null>;
        let duplicates: number;
        if (pending) {
            const {
                accountOf: triedAccounts,
                balanceCheck: triedCheck,
                categoryOf: triedCategories,
                duplicates: triedDuplicates,
            } = pending;
            accountOf = new Map(triedAccounts.map(({ id, key }) => [key, id]));
            balanceCheck = triedCheck;
            categoryOf = new Map(triedCategories.map(({ id, key }) => [key, id]));
            duplicates = triedDuplicates;
        } else {
            balanceCheck = balanceCheckable([...rows, ...statementRows], currencyOf(intoAccountId));
            duplicates = model.rows.filter((row) => row.duplicate && !row.ticked).length;
            const entryById = new Map(plan.entries.map((entry) => [entry.id, entry]));
            const byAccount = new Map<string, string | null>();
            const byCategory = new Map<string, string | null>();
            for (const row of rows) {
                const entry = entryById.get(entryOf.get(row.index) ?? "");
                if (entry) {
                    byAccount.set(row.fileAccount ?? ACCOUNT_COLUMN_NONE, entry.accountId);
                    byCategory.set(row.key, entry.categoryId);
                }
            }
            accountOf = byAccount;
            categoryOf = byCategory;
        }
        if (!pending) {
            const held = drafts?.holdPending(
                pendingOf({
                    accountOf,
                    at,
                    balanceCheck,
                    categoryOf,
                    draftId: draft.id,
                    duplicates,
                    entryOf,
                    plan,
                })
            );
            // Nothing reached storage, so a failed commit could never be replayed and might double a batch.
            if (held !== true) {
                on.failed("storage");
                return;
            }
        }
        const record: ImportRecord = {
            accountIds: [...new Set(plan.entries.flatMap((entry) => (entry.accountId ? [entry.accountId] : [])))],
            at,
            createdAccountIds: plan.accounts.map((account) => account.id),
            createdCategoryIds: plan.categories.map((category) => category.id),
            currency: currencyOf(draft.targets.includes("account") ? null : draft.intoAccountId),
            duplicates,
            entryIds: plan.entries.map((entry) => entry.id),
            id: draft.id,
            name: fileLabel(draft),
            repairPending: false,
            source: draft.source,
            statement: model.statement,
            transferIds: [],
            undoPending: false,
            undoneAt: null,
            ...sumTotals(plan.entries),
        };
        const written = importRows(ledger, plan, at);
        const land = async () => {
            if (await committer.commit(written)) {
                drafts?.forgetPending();
                records?.add(record);
                captureConsented("import_finished", {
                    rows: countBucket(plan.entries.length),
                    source: draft.source === "pdf" ? "pdf" : "csv",
                });
                on.saved({
                    accountChoices,
                    accountOf,
                    balanceCheck,
                    categoryOf,
                    draft,
                    faulty: model.faulty.filter(
                        (row) => row.account === null || accountChoices.get(row.account)?.kind !== "skip"
                    ),
                    recordId: record.id,
                    statement: model.statement,
                });
                return;
            }
            // Pushes go in batches, so earlier ones may have landed; resending the same rows can't double them.
            on.failed("commit");
        };
        void land();
    };
}

function netToneKind(net: number): "danger" | "default" | "income" {
    if (net === 0) {
        return "default";
    }
    return net > 0 ? "income" : "danger";
}

function LockedBalance({
    account,
    after,
    before,
    net,
}: {
    account: string;
    after: string;
    before: string;
    net: string;
}) {
    const { rail: copy } = useIntlayer("dashboard-import-app");
    const { flow } = useIntlayer("dashboard-import");
    return (
        <div className="px-1 pb-4 @min-[56rem]:hidden">
            <b className="text-app-body block font-medium">{account}</b>
            <div className="border-app-rule mt-2 flex min-h-10 items-center justify-between gap-3 border-b">
                <span className="text-muted-foreground text-app-label">{copy.before}</span>
                <span className="dash-figure">{before}</span>
            </div>
            <div className="border-app-rule flex min-h-10 items-center justify-between gap-3 border-b">
                <span className="text-muted-foreground text-app-label">{flow.netChange}</span>
                <span className="dash-figure">{net}</span>
            </div>
            <div className="border-app-rule mt-3 flex items-baseline justify-between gap-3 border-t border-b pt-3 pb-3">
                <span className="text-app-label">{copy.afterImport}</span>
                <code className="dash-figure text-app-heading leading-6 font-medium">{after}</code>
            </div>
        </div>
    );
}

/** Saving locks the review: the table, tabs and navigation stay visible but inert, with one status line. */
export function ImportingStep({ count, draft }: { count: number; draft: Draft }) {
    const copy = useIntlayer("dashboard-import");
    const reviewCopy = useIntlayer("dashboard-import-review");
    const { ledger } = useDashboard();
    const { money } = useDisplayFormat();
    const model = useFileModel(draft, []);
    const accountId = draft.targets.includes("account") ? null : draft.intoAccountId;
    const currency = useAccountCurrency()(accountId);
    const stepsRail = useImportSteps(draft.source, "review");
    const fileMeta = useFileMeta(model.rows, model.rows.length, {
        n: stepsRail.findIndex((step) => step.state === "current") + 1,
        total: stepsRail.length,
    });
    const rows = importable(model);
    const remembered = accountId === null ? null : rememberedProjection(draft.id, accountId);
    const current = accountId === null ? null : heldBalance(ledger, accountId);
    let projection = remembered;
    if (projection === null && accountId !== null && current !== null) {
        const plain = projectBalance(current, currency, []);
        if (plain) {
            const landedNet = rows.reduce((sum, row) => sum + (row.income ? row.amount : -row.amount), 0);
            projection = balanceCheckable(rows, currency)
                ? { after: current, before: current - landedNet, net: landedNet }
                : null;
        }
    }
    const account =
        accountId === null ? null : (ledger.books.accounts.find((row) => row.localId === accountId) ?? null);
    const excludedDuplicates = model.rows.filter((row) => row.duplicate !== null && !row.ticked).length;
    const facts: RailFact[] = [
        {
            label: reviewCopy.review.included,
            value: reviewCopy.review.includedCount({
                included: rows.length.toLocaleString(),
                total: model.rows.length.toLocaleString(),
            }),
        },
        {
            label: reviewCopy.review.duplicatesSkipped,
            value: excludedDuplicates.toLocaleString(),
        },
    ];
    if (draft.source === "pdf") {
        facts.push({ label: reviewCopy.done.readBy, value: copy.history.readByAi });
    }
    const balance: RailBalance | undefined =
        account && projection
            ? {
                  account: account.name,
                  after: money(projection.after, currency),
                  before: { value: money(projection.before, currency) },
                  net: {
                      tone: netToneKind(projection.net),
                      value: money(projection.net, currency, "always"),
                  },
              }
            : undefined;
    const shown = model.rows.slice(0, 16);
    const selectable = shown.filter((row) => row.duplicate === null);
    const lockedAccountLabel = (row: ModelRow) => row.fileAccount ?? account?.name ?? copy.match.none.value;
    return (
        <ImportPage>
            <ImportBar
                title={
                    <>
                        <span className="hidden @min-[56rem]:inline">{copy.title}</span>
                        <span className="@min-[56rem]:hidden">{copy.steps.review}</span>
                    </>
                }
            />
            <div className="flex min-w-0 flex-col @min-[56rem]:flex-row @min-[56rem]:items-start @min-[56rem]:gap-6">
                <Rail
                    balance={balance}
                    facts={facts}
                    file={{
                        mark: (
                            <Glyph
                                className="text-muted-foreground flex-none"
                                icon={SOURCE_ICON[draft.source]}
                                size={26}
                            />
                        ),
                        meta: fileMeta.meta,
                        name: fileLabel(draft),
                    }}
                    steps={stepsRail}
                    summary={{ meta: fileMeta.summaryMeta, name: fileLabel(draft) }}
                />
                <section className="min-w-0 flex-1">
                    <div className="border-app-rule hidden min-h-[52px] items-center justify-between gap-4 border-b pb-3 @min-[56rem]:flex">
                        <h2 className="text-app-heading leading-6 font-semibold">{copy.steps.review}</h2>
                        <span className="text-app-label flex items-center gap-2">
                            <span className="text-muted-foreground">{copy.columns.into}</span>
                            <span>{account?.name ?? ""}</span>
                        </span>
                    </div>
                    <output
                        aria-live="polite"
                        className="border-app-rule text-app-label flex min-h-11 items-center border-b py-2"
                    >
                        {reviewCopy.review.savingTitle({ count: count.toLocaleString() })}
                    </output>
                    <div className="mt-4 hidden @min-[56rem]:block">
                        <Tabs value="all">
                            <TabsList className="bg-app-fill rounded-app-lg w-full p-1 group-data-horizontal/tabs:h-11">
                                <TabsTrigger className="h-9 flex-1" disabled value="all">
                                    {copy.review.all}{" "}
                                    <span className="dash-figure font-normal">{model.rows.length}</span>
                                </TabsTrigger>
                                <TabsTrigger className="h-9 flex-1" disabled value="new">
                                    {copy.review.new}{" "}
                                    <span className="dash-figure font-normal">
                                        {
                                            model.rows.filter(
                                                (row) => row.duplicate === null && row.category.kind !== "none"
                                            ).length
                                        }
                                    </span>
                                </TabsTrigger>
                                <TabsTrigger className="h-9 flex-1" disabled value="pick">
                                    {copy.review.pickCategory}{" "}
                                    <span className="dash-figure font-normal">
                                        {
                                            model.rows.filter(
                                                (row) => row.duplicate === null && row.category.kind === "none"
                                            ).length
                                        }
                                    </span>
                                </TabsTrigger>
                                {model.rows.some((row) => row.duplicate !== null) ? (
                                    <TabsTrigger className="h-9 flex-1" disabled value="duplicates">
                                        {copy.review.duplicates}{" "}
                                        <span className="dash-figure font-normal">
                                            {model.rows.filter((row) => row.duplicate !== null).length}
                                        </span>
                                    </TabsTrigger>
                                ) : null}
                            </TabsList>
                        </Tabs>
                    </div>
                    <div className="hidden @min-[56rem]:block">
                        <ReviewTable
                            accountLabel={lockedAccountLabel}
                            bulk={false}
                            disabled
                            focused={null}
                            hasAccountColumn={draft.targets.includes("account")}
                            onCategory={() => undefined}
                            onFocus={() => undefined}
                            onImportAnyway={() => undefined}
                            onSelect={() => undefined}
                            onSelectAll={() => undefined}
                            onSkipDuplicate={() => undefined}
                            onTick={() => undefined}
                            rows={shown}
                            selectable={selectable}
                            selected={new Set()}
                        />
                    </div>
                    {account && projection ? (
                        <LockedBalance
                            account={account.name}
                            after={money(projection.after, currency)}
                            before={money(projection.before, currency)}
                            net={money(projection.net, currency, "always")}
                        />
                    ) : null}
                    <div className="flex min-h-11 items-center py-3">
                        <Button disabled size="sm" type="button" variant="outline">
                            {reviewCopy.review.savingButton}
                        </Button>
                    </div>
                </section>
            </div>
        </ImportPage>
    );
}

function useRepair({ finished, record }: { finished: Finished; record: ImportRecord }) {
    const committer = useLedgerCommitter();
    const store = useImportStore();
    const { ledger } = useDashboard();
    const [remaining, setRemaining] = useState(finished.faulty);
    const [left, setLeft] = useState(false);
    const [fixes, setFixes] = useState<Record<number, Fix>>({});
    const [retrying, setRetrying] = useState(false);
    const [retryFailed, setRetryFailed] = useState(false);
    const [frozen, setFrozen] = useState(false);
    const repair = useRef<{ at: number; key: string; plan: ReturnType<typeof planOf>["plan"] } | null>(null);
    const [madeAccounts, setMadeAccounts] = useState<ReadonlyMap<string, string>>(new Map());
    const { offsetAt } = ledger;
    const targets = {
        accountChoices: finished.accountChoices,
        accountOf: finished.accountOf,
        intoAccountId: finished.draft.intoAccountId,
        madeAccounts,
    };
    const accountCurrency = (id: string | null) =>
        ledger.books.accounts.find((row) => row.localId === id)?.currency ?? ledger.currency;
    const currencyFor = (row: Pick<FaultyRow, "account" | "currency">) =>
        row.currency ?? accountCurrency(repairDestination(row.account, targets));
    const dateFormat = finished.draft.dateFormat ?? "";
    const repaired = remaining.flatMap((row) => {
        const fix = fixes[row.index] ?? NO_FIX;
        const fixed = fix.unreadable ? null : repairRow(row, fix, { dateFormat, offsetAt });
        return fixed ? [{ fixed, row }] : [];
    });
    const saving = retrying || record.repairPending;
    const retry = () => {
        if (retrying) {
            return;
        }
        // The row may have been undone on another tab since this screen rendered.
        const current = store?.snapshot().find((row) => row.id === record.id) ?? record;
        if (current.undoneAt !== null) {
            return;
        }
        const key = JSON.stringify(
            repaired.map(({ fixed, row }) => [
                row.index,
                fixed.at,
                fixed.amount,
                fixed.income,
                fixed.currency,
                fixed.label,
            ])
        );
        let attempt = repair.current?.key === key ? repair.current : null;
        if (attempt === null) {
            const rows = repaired.map(({ fixed }: { fixed: FileRow }): PlanRow => {
                const categoryId = finished.categoryOf.get(groupKey(fixed)) ?? null;
                return {
                    ...fixed,
                    category: categoryId === null ? { kind: "none" } : { id: categoryId, kind: "existing" },
                    currency: currencyFor(fixed),
                    fileAccount: fixed.account,
                    name: fixed.label,
                };
            });
            const accounts = new Map<string, AccountChoice>();
            for (const [value, choice] of finished.accountChoices) {
                const id = finished.accountOf.get(value) ?? madeAccounts.get(value);
                accounts.set(value, id ? { id, kind: "existing" } : choice);
            }
            const { plan } = planOf({
                accounts,
                intoAccountId: finished.accountOf.get(ACCOUNT_COLUMN_NONE) ?? finished.draft.intoAccountId,
                newId: () => crypto.randomUUID(),
                rows,
            });
            attempt = { at: nowMs(), key, plan };
            repair.current = attempt;
        }
        const { plan } = attempt;
        setRetrying(true);
        setRetryFailed(false);
        // Fresh ids would double the rows the failed attempt may already have landed.
        setFrozen(true);
        // Before the commit: a batch that lands and then fails must still be covered by Undo.
        if (store) {
            store.change(record.id, attemptedRepair(current, plan));
        }
        const release = markInFlight(record.id);
        void committer
            .commit(importRows(ledger, plan, attempt.at))
            .then((committed) => {
                if (!committed) {
                    setRetryFailed(true);
                    const latest = store?.snapshot().find((row) => row.id === record.id) ?? current;
                    if (latest.repairPending) {
                        store?.change(record.id, { repairPending: false });
                    }
                    return;
                }
                repair.current = null;
                setFrozen(false);
                const latest = store?.snapshot().find((row) => row.id === record.id) ?? current;
                if (latest.undoneAt !== null) {
                    return;
                }
                const added = sumTotals(plan.entries);
                store?.change(record.id, {
                    in: latest.in + added.in,
                    inCount: latest.inCount + added.inCount,
                    out: latest.out + added.out,
                    outCount: latest.outCount + added.outCount,
                    repairPending: false,
                });
                setMadeAccounts(
                    new Map([...madeAccounts, ...plan.accounts.map((account) => [account.name, account.id] as const)])
                );
                const fixedIndexes = new Set(repaired.map(({ row }) => row.index));
                setRemaining(remaining.filter((row) => !fixedIndexes.has(row.index)));
            })
            .finally(() => {
                release();
                setRetrying(false);
            });
    };
    return {
        currencyFor,
        fixes,
        frozen,
        left,
        repaired,
        remaining,
        retry,
        retryFailed,
        retrying,
        saving,
        setFixes,
        setLeft,
    };
}

function readByOf(source: Draft["source"], history: ReturnType<typeof useIntlayer<"dashboard-import">>["history"]) {
    if (source === "pdf") {
        return history.readByAi;
    }
    if (source === "notion") {
        return history.readByNotion;
    }
    return history.readByDevice;
}

function DoneUndone({
    accountName,
    balance,
    currency,
    money,
    onSee,
}: {
    accountName: string;
    balance: number | null;
    currency: string;
    money: (amount: number, currency: string, sign?: "always" | "auto") => string;
    onSee: () => void;
}) {
    const copy = useIntlayer("dashboard-import");
    const reviewCopy = useIntlayer("dashboard-import-review");
    const { done } = copy;
    return (
        <Notice
            action={
                <Button onClick={onSee} type="button" variant="default">
                    {done.openTransactions}
                </Button>
            }
            detail={reviewCopy.done.undoneDetail}
        >
            {accountName !== "" && balance !== null
                ? reviewCopy.done.accountBack({
                      account: accountName,
                      amount: money(balance, currency),
                  })
                : done.undoneTitle}
        </Notice>
    );
}

function DoneFacts({
    canUndo,
    record,
    reviewCopy,
}: {
    canUndo: boolean;
    record: ImportRecord;
    reviewCopy: ReturnType<typeof useIntlayer<"dashboard-import-review">>;
}) {
    const copy = useIntlayer("dashboard-import");
    const { done } = copy;
    const review = reviewCopy.done;
    return (
        <div className="border-app-rule mt-4 border-t pt-4 @min-[56rem]:hidden">
            {record.duplicates > 0 ? (
                <b className="text-app-body block font-medium">
                    {done.duplicatesSkipped({ count: record.duplicates })}
                </b>
            ) : null}
            {canUndo ? (
                <p className="text-muted-foreground text-app-label mt-1 leading-5">{review.undoAvailableNote}</p>
            ) : null}
        </div>
    );
}

function DoneBottom({
    accountName,
    canUndo,
    canLatest,
    byCurrency,
    entries,
    record,
    partial,
    remaining,
    fixes,
    frozen,
    repaired,
    retryFailed,
    saving,
    setFixes,
    setLeft,
    retry,
    statementText,
    statementTone,
    written,
}: {
    accountName: ReactNode;
    canUndo: boolean;
    canLatest: boolean;
    byCurrency: ReturnType<typeof totalsByCurrency>;
    entries: readonly LatestEntry[];
    record: ImportRecord;
    partial: boolean;
    remaining: readonly FaultyRow[];
    fixes: Readonly<Record<number, Fix>>;
    frozen: boolean;
    repaired: readonly { fixed: FileRow; row: FaultyRow }[];
    retryFailed: boolean;
    saving: boolean;
    setFixes: (change: (current: Record<number, Fix>) => Record<number, Fix>) => void;
    setLeft: (left: boolean) => void;
    retry: () => void;
    statementText: ReactNode;
    statementTone: string;
    written: number;
}) {
    const copy = useIntlayer("dashboard-import");
    const reviewCopy = useIntlayer("dashboard-import-review");
    const { done, home, tabs } = copy;
    const see = useSeeEntries();
    return (
        <>
            {statementText ? (
                <Notice>
                    <span className={statementTone}>{statementText}</span>
                </Notice>
            ) : null}
            <DoneFigures
                accountName={accountName}
                byCurrency={byCurrency}
                currency={record.currency}
                duplicates={record.duplicates}
                written={written}
            />
            <DoneBreakdown byCurrency={byCurrency} canLatest={canLatest} currency={record.currency} entries={entries} />
            {partial ? (
                <FaultyRows
                    fixes={fixes}
                    frozen={frozen}
                    faulty={remaining}
                    onFix={(index, change) =>
                        setFixes((current) => ({
                            ...current,
                            [index]: { ...(current[index] ?? NO_FIX), ...change },
                        }))
                    }
                    onLeave={() => setLeft(true)}
                    onRetry={retry}
                    retryCount={repaired.length}
                    retryFailed={retryFailed}
                    saving={saving}
                />
            ) : (
                <>
                    <DoneFacts canUndo={canUndo} record={record} reviewCopy={reviewCopy} />
                    <div className="border-app-rule mt-4 flex flex-wrap items-center justify-between gap-2 border-t pt-4 [&_button]:max-sm:min-h-11">
                        <div className="min-w-0">
                            <Button
                                className="text-app-ink -ms-2 hidden @min-[56rem]:inline-flex"
                                nativeButton={false}
                                render={<Link search={{ tab: "history" }} to="/import" />}
                                size="sm"
                                variant="ghost"
                            >
                                {tabs.history}
                            </Button>
                            {canUndo ? (
                                <UndoDialog
                                    record={record}
                                    trigger={
                                        <Button
                                            className="text-app-ink -ms-2 @min-[56rem]:hidden"
                                            size="sm"
                                            type="button"
                                            variant="ghost"
                                        >
                                            {home.undoImport}
                                        </Button>
                                    }
                                />
                            ) : null}
                        </div>
                        <Button className="ms-auto" onClick={() => see(record)} type="button" variant="default">
                            {done.openTransactions}
                        </Button>
                    </div>
                </>
            )}
        </>
    );
}

function doneFactsOf({
    intoName,
    left,
    readBy,
    record,
    recordDay,
    remaining,
    reviewCopy,
    undone,
    status,
}: {
    intoName: ReactNode;
    left: boolean;
    readBy: ReactNode;
    record: ImportRecord;
    recordDay: ReturnType<typeof useRecordDay>;
    remaining: readonly FaultyRow[];
    reviewCopy: ReturnType<typeof useIntlayer<"dashboard-import-review">>;
    undone: boolean;
    status: ReturnType<typeof useIntlayer<"dashboard-import">>["status"];
}) {
    const facts: RailFact[] = [
        { label: reviewCopy.done.account, value: intoName },
        undone
            ? {
                  label: status.undone,
                  value: <span className="dash-figure">{recordDay.date(record.undoneAt ?? record.at)}</span>,
              }
            : {
                  label: reviewCopy.done.saved,
                  value: <span className="dash-figure">{recordDay.date(record.at)}</span>,
              },
        { label: reviewCopy.done.readBy, value: readBy },
    ];
    if (left && remaining.length > 0) {
        facts.push({
            label: reviewCopy.done.skippedAfterReview,
            value: reviewCopy.meta.rows({ count: remaining.length }),
        });
    }
    return facts;
}

function doneStatementOf({
    accountName,
    balance,
    balanceCheck,
    currency,
    done,
    finished,
    money,
    partial,
    remainingCount,
    reviewCopy,
}: {
    accountName: string;
    balance: number | null;
    balanceCheck: boolean;
    currency: string;
    done: ReturnType<typeof useIntlayer<"dashboard-import">>["done"];
    finished: Finished;
    money: (amount: number, currency: string, sign?: "always" | "auto") => string;
    partial: boolean;
    remainingCount: number;
    reviewCopy: ReturnType<typeof useIntlayer<"dashboard-import-review">>;
}) {
    if (balance === null || finished.statement === null || !balanceCheck) {
        return { text: null, tone: "" };
    }
    const verdict = statementVerdict(balance, finished.statement);
    if (verdict === null) {
        return { text: null, tone: "" };
    }
    const end = money(verdict.end, currency);
    if (Math.abs(verdict.off) < 0.005) {
        return { text: reviewCopy.review.statementMatches({ end }), tone: "" };
    }
    if (partial && remainingCount > 0) {
        return { text: done.offByRows({ amount: money(Math.abs(verdict.off), currency) }), tone: "text-app-warn" };
    }
    const keys = verdict.off > 0 ? reviewCopy.review.statementAbove : reviewCopy.review.statementBelow;
    return {
        text: keys({ account: accountName, amount: money(Math.abs(verdict.off), currency), end }),
        tone: "text-app-warn",
    };
}

function DoneLoaded({
    finished,
    onAnother,
    record,
    records,
}: {
    finished: Finished;
    onAnother: () => void;
    record: ImportRecord;
    records: readonly ImportRecord[];
}) {
    const copy = useIntlayer("dashboard-import");
    const reviewCopy = useIntlayer("dashboard-import-review");
    const { done, home, steps, tabs, title } = copy;
    const { ledger } = useDashboard();
    const navigate = useNavigate();
    const see = useSeeEntries();
    const currencyOf = useAccountCurrency();
    const { money } = useDisplayFormat();
    const recordDay = useRecordDay();
    const { draft } = finished;
    const accountId = draft.targets.includes("account") ? null : draft.intoAccountId;
    const accountName = ledger.books.accounts.find((row) => row.localId === accountId)?.name ?? "";
    const accountCount = record.accountIds.length;
    const unfiled = accountName === "" && accountCount === 0;
    const intoName: ReactNode = unfiled ? copy.match.none.value : accountName || home.accounts({ count: accountCount });
    const undone = record.undoneAt !== null;
    const stepsRail = useImportSteps(draft.source, undone ? "undone" : "done");
    const entryIds = new Set(record.entryIds);
    const fileRead =
        draft.dateFormat === null
            ? { faulty: [], rows: [] }
            : readRows({ header: draft.header, rows: draft.rows, width: draft.header.length }, draft.targets, {
                  dateFormat: draft.dateFormat,
                  offsetAt: ledger.offsetAt,
              });
    const metaDates = fileRead.rows.map((row) => ({ at: row.at }));
    const fileMeta = useFileMeta(metaDates.length > 0 ? metaDates : [{ at: record.at }], draft.rows.length, {
        n: stepsRail.length,
        total: stepsRail.length,
    });
    const repair = useRepair({ finished, record });
    const {
        currencyFor,
        fixes,
        frozen,
        left,
        repaired,
        remaining,
        retry,
        retryFailed,
        retrying,
        saving,
        setFixes,
        setLeft,
    } = repair;
    const savedTransactions = ledger.books.transactions.filter(
        (row) => row.deletedAt === null && entryIds.has(row.localId)
    );
    const savedRows: SavedRow[] = savedTransactions.map((row) => ({
        amount: row.amount,
        categoryId: row.categoryId ?? null,
        currency: row.currency ?? record.currency,
        income: row.income,
    }));
    const recent: LatestEntry[] = savedTransactions
        .toSorted((a, b) => b.date - a.date)
        .slice(0, 4)
        .map((row) => ({
            amount: row.amount,
            categoryId: row.categoryId ?? null,
            currency: row.currency ?? record.currency,
            date: row.date,
            income: row.income,
            localId: row.localId,
            note: row.note,
        }));
    const byCurrency = totalsByCurrency(savedRows);
    const submitted = left ? [] : repaired;
    const balanceCheck =
        finished.balanceCheck &&
        balanceCheckOf(
            savedRows,
            submitted.map(({ fixed }) => ({ currency: currencyFor(fixed) })),
            currencyOf(accountId)
        );
    const partial = !undone && remaining.length > 0 && !left;
    const written = savedRows.length;
    const balance = accountId === null ? null : heldBalance(ledger, accountId);
    const doneCurrency = accountId === null ? record.currency : currencyOf(accountId);
    const standing = undoable(records)?.id === record.id && !retrying;
    const canUndo = standing && !saving && !undone;
    const canLatest = canUndo && !partial && !(left && remaining.length > 0);
    const readBy = readByOf(draft.source, copy.history);
    const railFacts = doneFactsOf({
        intoName,
        left,
        readBy,
        record,
        recordDay,
        remaining,
        reviewCopy,
        undone,
        status: copy.status,
    });
    const undoBlock = canUndo ? (
        <div className="border-app-rule text-app-label flex min-h-[46px] items-center justify-between gap-3 border-b">
            <span className="text-muted-foreground">{reviewCopy.done.undoAvailable}</span>
            <span>{reviewCopy.done.untilNextImport}</span>
        </div>
    ) : null;
    const undoFooter = canUndo ? (
        <UndoDialog
            record={record}
            trigger={
                <Button
                    className="text-app-ink -ms-2 h-auto justify-start px-2 py-1"
                    size="sm"
                    type="button"
                    variant="ghost"
                >
                    {home.undoImport}
                </Button>
            }
        />
    ) : null;
    const statement = undone
        ? { text: null, tone: "" }
        : doneStatementOf({
              accountName,
              balance,
              balanceCheck,
              currency: doneCurrency,
              done,
              finished,
              money,
              partial,
              remainingCount: remaining.length,
              reviewCopy,
          });
    const heading = undone ? reviewCopy.steps.undone : steps.done;

    return (
        <ImportPage>
            <ImportBar
                back={
                    <Button
                        aria-label={copy.back.value}
                        className="-ms-2 size-11 flex-none"
                        onClick={() => {
                            navigate({ to: "/import" });
                        }}
                        size="icon"
                        type="button"
                        variant="ghost"
                    >
                        <Glyph icon={ArrowLeft01Icon} size={18} />
                    </Button>
                }
                title={
                    <>
                        <span className="hidden @min-[56rem]:inline">{title}</span>
                        <span className="@min-[56rem]:hidden">{heading}</span>
                    </>
                }
            >
                <Button
                    className="text-app-ink hidden max-sm:min-h-11 @min-[56rem]:inline-flex"
                    onClick={onAnother}
                    size="sm"
                    type="button"
                    variant="ghost"
                >
                    {done.importAnother}
                </Button>
                <Button
                    className="text-app-ink max-sm:min-h-11 @min-[56rem]:hidden"
                    nativeButton={false}
                    render={<Link search={{ tab: "history" }} to="/import" />}
                    size="sm"
                    variant="ghost"
                >
                    {tabs.history}
                </Button>
            </ImportBar>
            <div className="flex min-w-0 flex-col @min-[56rem]:flex-row @min-[56rem]:items-start @min-[56rem]:gap-6">
                <Rail
                    details={undoBlock}
                    facts={railFacts}
                    file={{
                        mark: (
                            <Glyph
                                className="text-muted-foreground flex-none"
                                icon={SOURCE_ICON[draft.source]}
                                size={26}
                            />
                        ),
                        meta: fileMeta.meta,
                        name: fileLabel(draft),
                    }}
                    footer={undoFooter}
                    steps={stepsRail}
                    summary={{ meta: fileMeta.summaryMeta, name: fileLabel(draft) }}
                />
                <section className="min-w-0 flex-1">
                    <h2
                        className={`text-app-heading hidden pb-3 leading-6 font-semibold @min-[56rem]:block ${undone ? "border-app-rule mb-4 border-b" : "mb-4"}`}
                    >
                        {heading}
                    </h2>
                    {undone ? (
                        <DoneUndone
                            accountName={accountName}
                            balance={balance}
                            currency={doneCurrency}
                            money={money}
                            onSee={() => see(record)}
                        />
                    ) : (
                        <DoneBottom
                            accountName={accountName || intoName}
                            byCurrency={byCurrency}
                            canLatest={canLatest}
                            canUndo={canUndo}
                            entries={recent}
                            fixes={fixes}
                            frozen={frozen}
                            partial={partial}
                            record={record}
                            remaining={remaining}
                            repaired={repaired}
                            retry={retry}
                            retryFailed={retryFailed}
                            saving={saving}
                            setFixes={setFixes}
                            setLeft={setLeft}
                            statementText={statement.text}
                            statementTone={statement.tone}
                            written={written}
                        />
                    )}
                </section>
            </div>
        </ImportPage>
    );
}

export function DoneStep({ finished, onAnother }: { finished: Finished; onAnother: () => void }) {
    const store = useImportStore();
    const records = useImportHistory(store);
    const record = records.find((row) => row.id === finished.recordId);
    if (!record) {
        return null;
    }
    return <DoneLoaded finished={finished} onAnother={onAnother} record={record} records={records} />;
}
