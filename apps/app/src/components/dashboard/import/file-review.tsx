import { useEventListener, useOnChange } from "@outlayr/shared/lifecycle";
import { Link, useNavigate } from "@tanstack/react-router";
import { useContext, useRef, useState } from "react";
import type { ReactNode } from "react";
import { useIntlayer } from "react-intlayer";

import { Glyph } from "@/components/dashboard/accounts/glyph";
import { heldBalance } from "@/components/dashboard/accounts/model";
import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { Button } from "@/components/ui/button";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { openAccounts } from "@/lib/dashboard-series-ledger";
import { balanceCheckable } from "@/lib/import-file";
import type { CategoryChoice } from "@/lib/import-plan";
import { widestMoney } from "@/lib/ledger";
import { useDisplayFormat } from "@/lib/ledger-settings";
import { viewTransition } from "@/lib/motion";

import { SelectionDock, Steady } from "../floating-bar";
import { projectBalance, statementVerdict } from "./done-totals";
import type { BalanceProjection } from "./done-totals";
import { changeIntoAccount } from "./draft";
import type { Draft, DraftStore } from "./draft";
import { useFileMeta } from "./file-meta";
import { AccountPick, draftName, NONE } from "./file-parts";
import { FileShell, fileSteps, railSteps, stepPosition, useFileStepLabels } from "./file-shell";
import { netTone, netToneKind } from "./history-detail";
import type { FileModel, ModelRow } from "./model";
import { ImportOriginContext, SOURCE_ICON } from "./parts";
import type { RailBalance, RailFact } from "./rail";
import { ReviewCategoryPick } from "./review-category";
import { ReviewTable, SelectAllBox } from "./review-table";

const PAGE = 16;
const MATCHED = 0.005;
type Filter = "all" | "duplicates" | "new" | "pick";

/** Rows bound for an account the user chose to leave out never get written. */
export function importable(model: FileModel) {
    return model.rows.filter((row) => row.ticked);
}

/** A lost plan cannot be replayed with the same ids, so a fresh Import stays off until the person starts over. */
function importState({
    failed,
    importing,
    lost,
    retryCount,
}: {
    failed: boolean;
    importing: number;
    lost: boolean;
    retryCount: number | null;
}) {
    if (lost) {
        return { disabled: true, empty: false, retry: false };
    }
    if (failed) {
        return { disabled: retryCount === 0, empty: retryCount === 0, retry: true };
    }
    return { disabled: importing === 0, empty: importing === 0, retry: false };
}

export function useAccountCurrency() {
    const { ledger } = useDashboard();
    return (id: string | null) =>
        openAccounts(ledger.books).find((row) => row.localId === id)?.currency ?? ledger.currency;
}

/** The destination account's rail projection, from the rows review would import. */
export function useReviewProjection(draft: Draft, model: FileModel) {
    const { ledger } = useDashboard();
    const accountId = draft.targets.includes("account") ? null : draft.intoAccountId;
    const currency = useAccountCurrency()(accountId);
    const account =
        accountId === null ? null : (openAccounts(ledger.books).find((row) => row.localId === accountId) ?? null);
    const held = accountId === null ? null : heldBalance(ledger, accountId);
    const projection =
        held === null || accountId === null ? null : projectBalance(held, currency, importable(model), ledger.now);
    return { account, currency, projection };
}

const filterOf = (row: ModelRow): Exclude<Filter, "all"> => {
    if (row.duplicate) {
        return "duplicates";
    }
    return row.category.kind === "none" ? "pick" : "new";
};

/** A filter whose tab has gone reads as All, so the list never waits on a row type that is gone. */
const filterShown = (filter: Filter, duplicates: number): Filter =>
    filter === "duplicates" && duplicates === 0 ? "all" : filter;

function verdictOf(
    projection: ReturnType<typeof projectBalance>,
    statement: FileModel["statement"],
    accountId: string | null,
    balanced: boolean
) {
    if (projection === null || statement === null || accountId === null || !balanced) {
        return null;
    }
    return statementVerdict(projection.after, statement);
}

function netTotals(rows: readonly ModelRow[]) {
    const totals = new Map<string, number>();
    for (const row of rows) {
        const amount = row.income ? row.amount : -row.amount;
        totals.set(row.currency, (totals.get(row.currency) ?? 0) + amount);
    }
    return totals;
}

/** Per currency, the largest amount a selection can add up to in either direction. */
function widestNets(rows: readonly ModelRow[]) {
    const income = netTotals(rows.filter((row) => row.income));
    const spent = netTotals(rows.filter((row) => !row.income));
    return new Map(
        [...netTotals(rows).keys()].map((code) => [code, Math.max(income.get(code) ?? 0, -(spent.get(code) ?? 0))])
    );
}

function useAccountLabel(model: FileModel, accountId: string | null, hasAccountColumn: boolean) {
    const copy = useIntlayer("dashboard-import");
    const { match, review } = copy;
    const { ledger } = useDashboard();
    const account = openAccounts(ledger.books).find((row) => row.localId === accountId) ?? null;
    const accountName = account?.name ?? match.none.value;
    return (row: ModelRow) => {
        if (!hasAccountColumn) {
            return accountName;
        }
        const value = row.fileAccount;
        if (value === null) {
            return match.none.value;
        }
        const choice = model.accounts.find((each) => each.value === value)?.choice;
        if (choice?.kind === "existing") {
            return ledger.books.accounts.find((each) => each.localId === choice.id)?.name ?? value;
        }
        if (choice?.kind === "new") {
            return choice.type === "card" ? copy.resolve.newCard : copy.resolve.newAccount;
        }
        return choice?.kind === "skip" ? review.leftOut : value;
    };
}

function BalanceBlock({
    account,
    after,
    before,
    net: change,
}: {
    account: ReactNode;
    after: ReactNode;
    before: ReactNode;
    net: ReactNode;
}) {
    const { rail } = useIntlayer("dashboard-import-app");
    return (
        <div className="min-w-0 px-1 pb-4 @min-[56rem]:hidden">
            <b className="text-app-body block font-medium wrap-anywhere">{account}</b>
            <div className="mt-2">
                <div className="border-app-rule text-app-label flex min-h-10 items-center gap-3 border-b">
                    <span className="text-muted-foreground min-w-0 flex-1">{rail.before}</span>
                    <span className="dash-figure flex-none whitespace-nowrap">{before}</span>
                </div>
                <div className="border-app-rule text-app-label flex min-h-10 items-center gap-3 border-b">
                    <span className="text-muted-foreground min-w-0 flex-1">{rail.netChange}</span>
                    <span className="dash-figure flex-none whitespace-nowrap">{change}</span>
                </div>
            </div>
            <div className="border-app-rule mt-3 flex items-baseline justify-between gap-3 border-t border-b pt-3 pb-3">
                <span className="text-app-label">{rail.afterImport}</span>
                <code className="dash-figure text-app-heading leading-6 font-medium">{after}</code>
            </div>
        </div>
    );
}

function NoticeRow({ action, children }: { action?: ReactNode; children: ReactNode }) {
    return (
        <div className="border-app-rule text-app-label flex min-h-11 flex-wrap items-center gap-x-3 gap-y-1 border-b py-2">
            <span className="min-w-0 flex-1 wrap-anywhere">{children}</span>
            {action}
        </div>
    );
}

const TABS_TRIGGER =
    "text-app-label text-muted-foreground data-active:text-app-ink hover:text-app-ink h-9 flex-1 gap-1.5 rounded-md max-sm:min-h-11";

function tabsOf(
    counts: { all: number; duplicates: number; new: number; pick: number },
    review: ReturnType<typeof useIntlayer<"dashboard-import">>["review"],
    reviewCopy: ReturnType<typeof useIntlayer<"dashboard-import-review">>
) {
    const tabs: { count: number; label: ReactNode; short: string; value: Filter }[] = [
        { count: counts.all, label: review.all, short: review.all.value, value: "all" },
        { count: counts.new, label: review.new, short: review.new.value, value: "new" },
        { count: counts.pick, label: review.pickCategory, short: reviewCopy.review.pickShort.value, value: "pick" },
    ];
    if (counts.duplicates > 0) {
        tabs.push({
            count: counts.duplicates,
            label: review.duplicates,
            short: review.duplicates.value,
            value: "duplicates",
        });
    }
    return tabs;
}

/** Bulk edit starts from the footer, so its bar keeps a free strip under that footer at all times. */
function BulkBar({
    bulk,
    editLocked,
    entering,
    mixed,
    money,
    onApplyCategory,
    onExitBulk,
    onLeaveOut,
    pickedCount,
    selectedNet,
    shared,
    widest,
}: {
    bulk: boolean;
    editLocked: boolean;
    entering: readonly ModelRow[];
    mixed: boolean;
    money: (amount: number, currency: string, sign?: "always" | "auto") => string;
    onApplyCategory: (choice: CategoryChoice) => void;
    onExitBulk: () => void;
    onLeaveOut: () => void;
    pickedCount: number;
    selectedNet: ReadonlyMap<string, number>;
    shared: CategoryChoice | null;
    widest: { count: number; nets: ReadonlyMap<string, number> };
}) {
    const copy = useIntlayer("dashboard-import");
    const reviewCopy = useIntlayer("dashboard-import-review");
    const nets = [...selectedNet];
    const picker = mixed ? (
        <ReviewCategoryPick
            choice={null}
            disabled
            income={false}
            newName={null}
            onPick={() => undefined}
            placeholder={reviewCopy.review.bulkMixed.value}
            title={reviewCopy.review.bulkEdit.value}
            variant="default"
        />
    ) : (
        <ReviewCategoryPick
            choice={shared}
            disabled={editLocked || entering.length === 0}
            income={entering[0]?.income ?? true}
            newName={shared?.kind === "new" ? shared.name : null}
            onPick={onApplyCategory}
            placeholder={copy.columns.category.value}
            title={reviewCopy.review.bulkEdit.value}
            variant="default"
        />
    );
    return (
        <SelectionDock open={bulk} spacerClassName="@min-[56rem]:h-20" surfaceClassName="rounded-app-2xl">
            <div className="text-app-label flex max-w-full flex-wrap items-center gap-x-3 gap-y-1.5 px-3 py-2">
                <span className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5">
                    <b className="text-app-body text-app-ink font-medium">{reviewCopy.review.bulkEdit}</b>
                    <Steady
                        className="text-muted-foreground"
                        widest={String(reviewCopy.review.bulkSelected({ count: widest.count }))}
                    >
                        {reviewCopy.review.bulkSelected({ count: pickedCount })}
                    </Steady>
                    <span className="dash-figure flex min-w-0 flex-col">
                        {[...widest.nets].map(([code, total], line) => {
                            const net = nets[line];
                            return (
                                <Steady
                                    className={net && netTone(net[1])}
                                    key={code}
                                    widest={widestMoney((amount) => money(amount, code, "always"), total)}
                                >
                                    {net ? money(net[1], net[0], "always") : "\u00A0"}
                                </Steady>
                            );
                        })}
                    </span>
                </span>
                <span className="flex min-w-0 flex-wrap items-center gap-2 sm:ms-auto">
                    {picker}
                    <Button
                        className="text-app-ink max-sm:min-h-11"
                        disabled={editLocked}
                        onClick={onLeaveOut}
                        size="sm"
                        type="button"
                        variant="ghost"
                    >
                        {copy.review.skip}
                    </Button>
                    <Button
                        className="text-app-ink max-sm:min-h-11"
                        disabled={editLocked}
                        onClick={onExitBulk}
                        size="sm"
                        type="button"
                        variant="ghost"
                    >
                        {reviewCopy.review.exitBulk}
                    </Button>
                </span>
            </div>
        </SelectionDock>
    );
}

function IntoPicker({ disabled, draft, store }: { disabled: boolean; draft: Draft; store: DraftStore }) {
    const copy = useIntlayer("dashboard-import");
    return (
        <AccountPick
            disabled={disabled}
            extra={[{ label: copy.match.none.value, value: NONE }]}
            onPick={(value) => changeIntoAccount(store, draft, value === NONE ? null : value)}
            placeholder={copy.resolve.pickAccount.value}
            value={draft.intoAccountId ?? NONE}
        />
    );
}

function PhoneListHeader({
    accountPicker,
    all,
    disabled,
    onSelectAll,
    some,
}: {
    accountPicker?: ReactNode;
    all: boolean;
    disabled: boolean;
    onSelectAll: (checked: boolean) => void;
    some: boolean;
}) {
    const copy = useIntlayer("dashboard-import");
    return (
        <div className="border-app-rule flex min-h-11 items-center gap-3 border-b py-1 @min-[56rem]:hidden">
            <label className="flex min-h-11 items-center gap-3">
                <SelectAllBox
                    all={all}
                    disabled={disabled}
                    label={copy.review.selectAll.value}
                    onSelect={onSelectAll}
                    some={some}
                />
                <span className="text-app-body">{copy.review.selectAll}</span>
            </label>
            {accountPicker}
        </div>
    );
}

function MetaButtons({
    bulk,
    disabled,
    onBulk,
    onClear,
    onSelectAll,
}: {
    bulk: boolean;
    disabled: boolean;
    onBulk: () => void;
    onClear: () => void;
    onSelectAll: () => void;
}) {
    const copy = useIntlayer("dashboard-import");
    const reviewCopy = useIntlayer("dashboard-import-review");
    const trigger = useRef<HTMLButtonElement>(null);
    useOnChange([bulk], ([active]) => {
        if (!active) {
            trigger.current?.focus({ preventScroll: true });
        }
    });
    if (bulk) {
        return (
            <>
                <Button
                    className="text-app-ink max-sm:min-h-11"
                    disabled={disabled}
                    onClick={onSelectAll}
                    size="sm"
                    type="button"
                    variant="ghost"
                >
                    {reviewCopy.review.selectAllNew}
                </Button>
                <Button
                    className="text-app-ink max-sm:min-h-11"
                    disabled={disabled}
                    onClick={onClear}
                    size="sm"
                    type="button"
                    variant="ghost"
                >
                    {reviewCopy.review.clearSelection}
                </Button>
            </>
        );
    }
    return (
        <>
            <Button
                className="text-app-ink max-sm:min-h-11"
                disabled={disabled}
                onClick={onSelectAll}
                size="sm"
                type="button"
                variant="ghost"
            >
                {copy.review.selectAll}
            </Button>
            <Button
                className="text-app-ink max-sm:min-h-11"
                disabled={disabled}
                ref={trigger}
                onClick={onBulk}
                size="sm"
                type="button"
                variant="ghost"
            >
                {reviewCopy.review.bulkEdit}
            </Button>
        </>
    );
}

function ReviewFooter({
    backDisabled,
    failed,
    importDisabled,
    label,
    lost,
    meta,
    onBack,
    onImport,
    onStartOver,
    retryDisabled,
    startOverDisabled,
}: {
    backDisabled: boolean;
    failed: boolean;
    importDisabled: boolean;
    label: ReactNode;
    lost: boolean;
    meta: ReactNode;
    onBack: () => void;
    onImport: () => void;
    onStartOver: () => void;
    retryDisabled: boolean;
    startOverDisabled: boolean;
}) {
    const copy = useIntlayer("dashboard-import");
    if (failed || lost) {
        return (
            <div className="flex flex-wrap items-center justify-end gap-2 py-3 [&_button]:max-sm:min-h-11">
                <Button
                    data-recovery={lost || retryDisabled || undefined}
                    disabled={startOverDisabled}
                    onClick={onStartOver}
                    size="sm"
                    type="button"
                    variant="outline"
                >
                    {copy.match.chooseDifferent}
                </Button>
                {lost ? (
                    <Button
                        nativeButton={false}
                        render={<Link search={{ tab: "history" }} to="/import" />}
                        size="sm"
                        variant="outline"
                    >
                        {copy.tabs.history}
                    </Button>
                ) : (
                    <Button data-recovery disabled={retryDisabled} onClick={onImport} type="button" variant="default">
                        {copy.retry}
                    </Button>
                )}
            </div>
        );
    }
    return (
        <div className="flex flex-wrap items-center gap-2 py-3">
            <div className="me-auto hidden items-center gap-1 @min-[56rem]:flex">{meta}</div>
            <div className="flex min-w-0 flex-1 items-center justify-between gap-2 @min-[56rem]:flex-none [&_button]:max-sm:min-h-11">
                <Button disabled={backDisabled} onClick={onBack} size="sm" type="button" variant="ghost">
                    {copy.back}
                </Button>
                <Button disabled={importDisabled} onClick={onImport} type="button" variant="default">
                    {label}
                </Button>
            </div>
        </div>
    );
}

function ReviewNotice({
    blocked,
    currency,
    failed,
    lost,
    money,
    nothing,
    onStartOver,
    restored,
    startOverDisabled,
    verdict,
}: {
    blocked: boolean;
    currency: string;
    failed: boolean;
    lost: boolean;
    money: (amount: number, currency: string, sign?: "always" | "auto") => string;
    nothing: boolean;
    onStartOver: () => void;
    restored: boolean;
    startOverDisabled: boolean;
    verdict: { account: string; end: number; off: number } | null;
}) {
    const copy = useIntlayer("dashboard-import");
    const reviewCopy = useIntlayer("dashboard-import-review");
    if (lost) {
        return <NoticeRow>{reviewCopy.review.lostBatch}</NoticeRow>;
    }
    if (failed) {
        const text = blocked ? reviewCopy.review.storageBlocked : reviewCopy.review.retryInterrupted;
        return <NoticeRow>{text}</NoticeRow>;
    }
    if (restored) {
        return (
            <NoticeRow
                action={
                    <Button
                        className="text-app-ink -me-2 px-2"
                        disabled={startOverDisabled}
                        onClick={onStartOver}
                        size="sm"
                        type="button"
                        variant="ghost"
                    >
                        {copy.match.chooseDifferent}
                    </Button>
                }
            >
                {reviewCopy.review.resuming}
            </NoticeRow>
        );
    }
    if (nothing) {
        return <NoticeRow>{reviewCopy.review.nothingToImport}</NoticeRow>;
    }
    if (verdict === null) {
        return null;
    }
    const endText = money(verdict.end, currency);
    if (Math.abs(verdict.off) < MATCHED) {
        return <NoticeRow>{reviewCopy.review.statementMatches({ end: endText })}</NoticeRow>;
    }
    const keys = verdict.off > 0 ? reviewCopy.review.statementAbove : reviewCopy.review.statementBelow;
    return (
        <NoticeRow>
            {keys({ account: verdict.account, amount: money(Math.abs(verdict.off), currency), end: endText })}
        </NoticeRow>
    );
}

function ReviewTabs({
    filter,
    locked,
    onFilter,
    tabs,
}: {
    filter: Filter;
    locked: boolean;
    onFilter: (next: Filter) => void;
    tabs: readonly { count: number; label: ReactNode; short: string; value: Filter }[];
}) {
    return (
        <Tabs
            className="min-w-0"
            onValueChange={(value) => {
                const next = tabs.find((tab) => tab.value === value);
                if (next) {
                    onFilter(next.value);
                }
            }}
            value={filter}
        >
            <TabsList className="bg-app-fill rounded-app-lg w-full p-1 group-data-horizontal/tabs:h-11 max-sm:h-auto!">
                {tabs.map((tab) => (
                    <TabsTrigger className={TABS_TRIGGER} disabled={locked} key={tab.value} value={tab.value}>
                        <span className="@min-[56rem]:hidden">{tab.short}</span>
                        <span className="hidden @min-[56rem]:inline">{tab.label}</span>
                        <span className="dash-figure text-muted-foreground text-app-label font-normal">
                            {tab.count}
                        </span>
                    </TabsTrigger>
                ))}
            </TabsList>
        </Tabs>
    );
}

export function ReviewStep({
    blocked,
    draft,
    failed,
    lost,
    model,
    onBack,
    onImport,
    onStartOver,
    projection,
    restored,
    retryCount,
    startOverDisabled,
    store,
}: {
    blocked: boolean;
    draft: Draft;
    /** The last write didn't finish, so some of its rows may already be in the ledger. */
    failed: boolean;
    /** The attempt's plan never reached storage, so its ids cannot be replayed. */
    lost: boolean;
    model: FileModel;
    onBack: () => void;
    onImport: (projection: BalanceProjection | null) => void;
    onStartOver: () => void;
    projection: BalanceProjection | null;
    restored: boolean;
    /** The frozen plan's rows, when a failed write waits to be replayed. */
    retryCount: number | null;
    /** A resumed send or a ledger still loading would leave the recovered record incomplete. */
    startOverDisabled: boolean;
    store: DraftStore;
}) {
    const copy = useIntlayer("dashboard-import");
    const { columns, flow, review, steps } = copy;
    const reviewCopy = useIntlayer("dashboard-import-review");
    const { rail: railCopy } = useIntlayer("dashboard-import-app");
    const { money } = useDisplayFormat();
    const { ledger } = useDashboard();
    const navigate = useNavigate();
    const fromData = useContext(ImportOriginContext);
    const [filter, setFilter] = useState<Filter>("all");
    const lastPick = useRef<number | null>(null);
    const [selected, setSelected] = useState<readonly number[]>([]);
    const [page, setPage] = useState(0);
    const [bulk, setBulk] = useState(false);
    const [focused, setFocused] = useState<number | null>(null);

    const hasAccountColumn = draft.targets.includes("account");
    const accountId = hasAccountColumn ? null : draft.intoAccountId;
    const currency = useAccountCurrency()(accountId);
    const accountLabel = useAccountLabel(model, accountId, hasAccountColumn);
    const count = (which: Exclude<Filter, "all">) => model.rows.filter((row) => filterOf(row) === which).length;
    const effective = filterShown(filter, count("duplicates"));
    const visible = effective === "all" ? model.rows : model.rows.filter((row) => filterOf(row) === effective);
    const rows = importable(model);
    const statementRows = model.rows.filter((row) => row.balance !== null);
    const balanced = balanceCheckable([...rows, ...statementRows], currency);
    const excludedDuplicates = model.rows.filter((row) => row.duplicate !== null && !row.ticked).length;
    const importing = rows.length;
    const label = importing === 1 ? review.importOne : review.importCount({ count: importing.toLocaleString() });
    const state = importState({ failed, importing, lost, retryCount });
    const editLocked = failed || lost;
    const stepLabels = useFileStepLabels();
    const order = fileSteps("csv", draft.source);
    const stepsRail = railSteps(order, "review", stepLabels);
    const fileMeta = useFileMeta(model.rows, model.rows.length, stepPosition(order, "review"));
    const account =
        accountId === null ? null : (openAccounts(ledger.books).find((row) => row.localId === accountId) ?? null);
    const verdict = verdictOf(projection, model.statement, accountId, balanced);

    const tabs = tabsOf(
        { all: model.rows.length, duplicates: count("duplicates"), new: count("new"), pick: count("pick") },
        review,
        reviewCopy
    );
    const pages = Math.max(1, Math.ceil(visible.length / PAGE));
    const current = Math.min(page, pages - 1);
    const shown = visible.slice(current * PAGE, current * PAGE + PAGE);
    const chosen = new Set(selected);
    const selectable = visible.filter((row) => !row.skippedAccount && row.duplicate === null);
    // Recategorizing a checked row can move it off this tab, and a bulk action must not reach a hidden row.
    const picked = selectable.filter((row) => chosen.has(row.index));
    const includedVisible = selectable.filter((row) => row.ticked);
    const allIncluded = selectable.length > 0 && includedVisible.length === selectable.length;
    const someIncluded = includedVisible.length > 0;
    const willImport = new Set(rows.map((row) => row.index));
    const entering = picked.filter((row) => willImport.has(row.index));
    const mixed = new Set(entering.map((row) => row.income)).size > 1;
    const first = entering[0]?.category;
    const shared =
        first && entering.every((row) => JSON.stringify(row.category) === JSON.stringify(first)) ? first : null;

    useEventListener(
        (listener: (event: KeyboardEvent) => void) => {
            document.addEventListener("keydown", listener);
            return () => document.removeEventListener("keydown", listener);
        },
        (event) => {
            if (event.key !== "Escape" || event.defaultPrevented || !bulk || editLocked) {
                return;
            }
            if (
                event.target instanceof Element &&
                event.target.closest("[data-slot=combobox-content], [role=dialog], [role=alertdialog]") !== null
            ) {
                return;
            }
            setBulk(false);
            setSelected([]);
            setFocused(null);
        },
        [bulk, editLocked]
    );

    const cancel = () => {
        store.clear();
        if (fromData) {
            void navigate({ to: "/settings/data" });
            return;
        }
        void navigate({ to: "/import", viewTransition: viewTransition("push-left", { back: true }) });
    };

    const tick = (row: ModelRow, on: boolean) => {
        if (row.duplicate) {
            return;
        }
        store.change({
            unticked: on
                ? draft.unticked.filter((index) => index !== row.index)
                : [...new Set([...draft.unticked, row.index])],
        });
    };

    const force = (row: ModelRow, on: boolean) => {
        store.change({
            forced: on
                ? [...new Set([...draft.forced, row.index])]
                : draft.forced.filter((index) => index !== row.index),
        });
    };

    const select = (row: ModelRow, on: boolean, range: boolean) => {
        const anchor = lastPick.current;
        const start =
            range && anchor !== null && chosen.has(anchor) ? selectable.findIndex((item) => item.index === anchor) : -1;
        const end = start < 0 ? -1 : selectable.indexOf(row);
        if (start >= 0 && end >= 0) {
            const span = selectable.slice(Math.min(start, end), Math.max(start, end) + 1);
            setSelected([...new Set([...selected, ...span.map((item) => item.index)])]);
            return;
        }
        lastPick.current = row.index;
        setSelected(on ? [...selected, row.index] : selected.filter((index) => index !== row.index));
    };

    const selectAll = (on: boolean) => {
        if (bulk) {
            setSelected(on ? selectable.map((row) => row.index) : []);
            return;
        }
        const next = new Set(draft.unticked);
        for (const row of selectable) {
            if (on) {
                next.delete(row.index);
            } else {
                next.add(row.index);
            }
        }
        store.change({ unticked: [...next] });
    };

    const applyCategory = (choice: CategoryChoice) => {
        store.change({
            rowCategories: {
                ...draft.rowCategories,
                ...Object.fromEntries(entering.map((row) => [String(row.index), choice])),
            },
        });
        setSelected([]);
    };

    const leaveOut = () => {
        const next = new Set(draft.unticked);
        for (const row of picked) {
            if (!row.duplicate) {
                next.add(row.index);
            }
        }
        store.change({
            forced: draft.forced.filter((index) => !picked.some((row) => row.index === index && row.duplicate)),
            unticked: [...next],
        });
        setSelected([]);
    };

    const enterBulk = () => {
        lastPick.current = null;
        setBulk(true);
        setSelected([]);
        setFocused(null);
    };

    const exitBulk = () => {
        setBulk(false);
        setSelected([]);
        setFocused(null);
    };

    const switchFilter = (next: Filter) => {
        setFilter(next);
        setPage(0);
        setSelected([]);
        setFocused(null);
    };

    const startImport = () => {
        onImport(projection);
    };

    const railBalance: RailBalance | undefined =
        account && projection
            ? {
                  account: account.name,
                  after: money(projection.after, currency),
                  before: {
                      label: railCopy.before,
                      value: money(projection.before, currency),
                  },
                  net: {
                      label: flow.netChange,
                      tone: netToneKind(projection.net),
                      value: money(projection.net, currency, "always"),
                  },
              }
            : undefined;
    const railFacts: RailFact[] = [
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
        railFacts.push({ label: reviewCopy.done.readBy, value: copy.history.readByAi });
    }

    const selectedNet = netTotals(picked);
    const tabsToolbar = <ReviewTabs filter={effective} locked={editLocked} onFilter={switchFilter} tabs={tabs} />;
    const bulkBar = (
        <BulkBar
            bulk={bulk}
            editLocked={editLocked}
            entering={entering}
            mixed={mixed}
            money={money}
            onApplyCategory={applyCategory}
            onExitBulk={exitBulk}
            onLeaveOut={leaveOut}
            pickedCount={picked.length}
            selectedNet={selectedNet}
            shared={shared}
            widest={{
                count: selectable.length,
                nets: widestNets(selectable),
            }}
        />
    );
    const verdictNotice = verdict && account ? { account: account.name, end: verdict.end, off: verdict.off } : null;
    const meta = (
        <MetaButtons
            bulk={bulk}
            disabled={editLocked || (!bulk && selectable.length === 0)}
            onBulk={enterBulk}
            onClear={() => setSelected([])}
            onSelectAll={() => selectAll(true)}
        />
    );

    return (
        <FileShell
            backDisabled={failed || lost}
            balance={railBalance}
            cancelDisabled={failed || lost}
            facts={railFacts}
            file={{
                mark: <Glyph className="text-muted-foreground flex-none" icon={SOURCE_ICON[draft.source]} size={26} />,
                meta: fileMeta.meta,
                name: draftName(draft),
            }}
            onBack={onBack}
            onCancel={cancel}
            phoneTitle={steps.review}
            step="review"
            steps={stepsRail}
            summary={{ meta: fileMeta.summaryMeta, name: draftName(draft) }}
        >
            <section className="min-w-0 flex-1">
                <div className="border-app-rule hidden min-h-[52px] items-center justify-between gap-4 border-b pb-3 @min-[56rem]:flex">
                    <h2 data-step-title tabIndex={-1} className="text-[17px] leading-6 font-semibold outline-none">
                        {steps.review}
                    </h2>
                    {hasAccountColumn ? (
                        <span className="text-app-label text-muted-foreground">{review.account}</span>
                    ) : (
                        <span className="flex items-center gap-2">
                            <span className="text-app-label text-muted-foreground">{columns.into}</span>
                            <span className="w-52 min-w-0">
                                <IntoPicker disabled={editLocked} draft={draft} store={store} />
                            </span>
                        </span>
                    )}
                </div>
                <ReviewNotice
                    blocked={blocked}
                    currency={currency}
                    failed={failed}
                    lost={lost}
                    money={money}
                    nothing={!bulk && importing === 0 && model.rows.length > 0}
                    onStartOver={onStartOver}
                    restored={restored}
                    startOverDisabled={startOverDisabled}
                    verdict={verdictNotice}
                />
                <div className="mt-4">{tabsToolbar}</div>
                <div className="mt-2">
                    {bulk ? null : (
                        <PhoneListHeader
                            accountPicker={
                                hasAccountColumn ? null : (
                                    <span className="ms-auto w-44 min-w-0">
                                        <IntoPicker disabled={editLocked} draft={draft} store={store} />
                                    </span>
                                )
                            }
                            all={allIncluded}
                            disabled={editLocked || selectable.length === 0}
                            onSelectAll={selectAll}
                            some={someIncluded}
                        />
                    )}
                    <ReviewTable
                        accountLabel={accountLabel}
                        bulk={bulk}
                        disabled={editLocked}
                        focused={focused}
                        hasAccountColumn={hasAccountColumn}
                        onCategory={(row, choice) =>
                            store.change({
                                rowCategories: { ...draft.rowCategories, [String(row.index)]: choice },
                            })
                        }
                        onFocus={setFocused}
                        onImportAnyway={(row) => force(row, true)}
                        onSelect={select}
                        onSelectAll={selectAll}
                        onSkipDuplicate={(row) => force(row, false)}
                        onTick={tick}
                        rows={shown}
                        selectable={selectable}
                        selected={chosen}
                    />
                    {pages > 1 ? (
                        <div className="text-muted-foreground text-app-label flex items-center justify-between gap-2 py-2">
                            <span>{review.showing({ shown: shown.length, total: visible.length })}</span>
                            <span className="flex gap-1.5">
                                <Button
                                    aria-label={review.previous.value}
                                    className="max-sm:min-h-11"
                                    disabled={current === 0}
                                    onClick={() => setPage(current - 1)}
                                    size="sm"
                                    type="button"
                                    variant="outline"
                                >
                                    {review.previous}
                                </Button>
                                <Button
                                    aria-label={review.next.value}
                                    className="max-sm:min-h-11"
                                    disabled={current >= pages - 1}
                                    onClick={() => setPage(current + 1)}
                                    size="sm"
                                    type="button"
                                    variant="outline"
                                >
                                    {review.next}
                                </Button>
                            </span>
                        </div>
                    ) : null}
                </div>
                {account && projection ? (
                    <BalanceBlock
                        account={account.name}
                        after={money(projection.after, currency)}
                        before={money(projection.before, currency)}
                        net={money(projection.net, currency, "always")}
                    />
                ) : null}
                <ReviewFooter
                    backDisabled={editLocked}
                    failed={failed}
                    importDisabled={state.disabled || editLocked}
                    label={label}
                    lost={lost}
                    meta={meta}
                    onBack={onBack}
                    onImport={startImport}
                    onStartOver={onStartOver}
                    retryDisabled={state.disabled}
                    startOverDisabled={startOverDisabled}
                />
                {bulkBar}
            </section>
        </FileShell>
    );
}
