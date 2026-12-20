import ArrowLeft01Icon from "@hugeicons/core-free-icons/ArrowLeft01Icon";
import { useEventListener } from "@outlayr/shared/lifecycle";
import { Link, useNavigate } from "@tanstack/react-router";
import { useContext, useState } from "react";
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
import { useDisplayFormat } from "@/lib/ledger-settings";
import { viewTransition } from "@/lib/motion";

import { projectBalance, statementVerdict } from "./done-totals";
import { changeIntoAccount } from "./draft";
import type { Draft, DraftStore } from "./draft";
import { useFileMeta } from "./file-meta";
import { AccountPick } from "./file-parts";
import { useImportSteps } from "./import-steps";
import type { FileModel, ModelRow } from "./model";
import { ImportBar, ImportOriginContext, ImportPage, SOURCE_ICON } from "./parts";
import { rememberProjection } from "./projection-cache";
import { Rail } from "./rail";
import type { RailBalance, RailFact } from "./rail";
import { ReviewCategoryPick } from "./review-category";
import { ReviewTable, SelectAllBox } from "./review-table";

const PAGE = 16;
const MATCHED = 0.005;
const NONE_ACCOUNT = "none";

type Filter = "all" | "duplicates" | "new" | "pick";

const EXTENSION = { csv: ".csv", notion: "", pdf: ".pdf" } as const;
const HAS_EXTENSION = /\.[^./\\]+$/;
export const fileLabel = (draft: Pick<Draft, "name" | "source">) => {
    const extension = EXTENSION[draft.source];
    return extension !== "" && !HAS_EXTENSION.test(draft.name) ? `${draft.name}${extension}` : draft.name;
};

/** Rows bound for an account the user chose to leave out never get written. */
export function importable(model: FileModel) {
    const skipped = new Set(model.accounts.flatMap((row) => (row.choice.kind === "skip" ? [row.value] : [])));
    return model.rows.filter((row) => row.ticked && (row.fileAccount === null || !skipped.has(row.fileAccount)));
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
    "text-app-label text-muted-foreground data-active:text-app-ink hover:text-app-ink h-9 flex-1 gap-1.5 rounded-md";

function netToneKind(net: number): "danger" | "default" | "income" {
    if (net === 0) {
        return "default";
    }
    return net > 0 ? "income" : "danger";
}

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

function ReviewToolbar({
    bulk,
    editLocked,
    entering,
    filter,
    mixed,
    money,
    onApplyCategory,
    onExitBulk,
    onFilter,
    onLeaveOut,
    pickedCount,
    selectedNet,
    shared,
    tabs,
}: {
    bulk: boolean;
    editLocked: boolean;
    entering: readonly ModelRow[];
    filter: Filter;
    mixed: boolean;
    money: (amount: number, currency: string, sign?: "always" | "auto") => string;
    onApplyCategory: (choice: CategoryChoice) => void;
    onExitBulk: () => void;
    onFilter: (next: Filter) => void;
    onLeaveOut: () => void;
    pickedCount: number;
    selectedNet: ReadonlyMap<string, number>;
    shared: CategoryChoice | null;
    tabs: readonly { count: number; label: ReactNode; short: string; value: Filter }[];
}) {
    const copy = useIntlayer("dashboard-import");
    const reviewCopy = useIntlayer("dashboard-import-review");
    if (!bulk) {
        return <ReviewTabs filter={filter} locked={editLocked} onFilter={onFilter} tabs={tabs} />;
    }
    const picker = mixed ? (
        <ReviewCategoryPick
            choice={null}
            disabled
            income={false}
            newName={null}
            onPick={() => undefined}
            placeholder={reviewCopy.review.bulkMixed.value}
            title={reviewCopy.review.bulkEdit}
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
            title={reviewCopy.review.bulkEdit}
            variant="default"
        />
    );
    return (
        <div className="app-bulk-in flex min-h-[52px] flex-wrap items-center gap-x-3 gap-y-2 border-b py-2">
            <span className="text-app-label flex flex-wrap items-baseline gap-x-2">
                <b className="text-app-body text-app-ink font-medium">{reviewCopy.review.bulkEdit}</b>
                <span className="text-muted-foreground">{reviewCopy.review.bulkSelected({ count: pickedCount })}</span>
                {pickedCount > 0 ? (
                    <span className="dash-figure flex flex-col">
                        {[...selectedNet].map(([code, total]) => (
                            <span className={netToneLabel(total)} key={code}>
                                {money(total, code, "always")}
                            </span>
                        ))}
                    </span>
                ) : null}
            </span>
            <span className="ms-auto flex flex-wrap items-center gap-2">
                {picker}
                <Button
                    className="text-app-ink"
                    disabled={editLocked}
                    onClick={onLeaveOut}
                    size="sm"
                    type="button"
                    variant="ghost"
                >
                    {copy.review.skip}
                </Button>
                <Button
                    className="text-app-ink"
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
    );
}

function IntoPicker({ disabled, draft, store }: { disabled: boolean; draft: Draft; store: DraftStore }) {
    const copy = useIntlayer("dashboard-import");
    return (
        <AccountPick
            disabled={disabled}
            extra={[{ label: copy.match.none.value, value: NONE_ACCOUNT }]}
            onPick={(value) => changeIntoAccount(store, draft, value === NONE_ACCOUNT ? null : value)}
            placeholder={copy.resolve.pickAccount.value}
            value={draft.intoAccountId ?? NONE_ACCOUNT}
            withCode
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
    if (bulk) {
        return (
            <>
                <Button
                    className="text-app-ink"
                    disabled={disabled}
                    onClick={onSelectAll}
                    size="sm"
                    type="button"
                    variant="ghost"
                >
                    {reviewCopy.review.selectAllNew}
                </Button>
                <Button
                    className="text-app-ink"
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
                className="text-app-ink"
                disabled={disabled}
                onClick={onSelectAll}
                size="sm"
                type="button"
                variant="ghost"
            >
                {copy.review.selectAll}
            </Button>
            <Button
                className="text-app-ink"
                disabled={disabled}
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
    if (lost) {
        return (
            <div className="flex flex-wrap items-center justify-end gap-2 py-3 [&_button]:max-sm:min-h-11">
                <Button disabled={startOverDisabled} onClick={onStartOver} size="sm" type="button" variant="outline">
                    {copy.match.chooseDifferent}
                </Button>
                <Button
                    nativeButton={false}
                    render={<Link search={{ tab: "history" }} to="/import" />}
                    size="sm"
                    variant="outline"
                >
                    {copy.tabs.history}
                </Button>
            </div>
        );
    }
    if (failed) {
        return (
            <div className="flex flex-wrap items-center justify-end gap-2 py-3 [&_button]:max-sm:min-h-11">
                <Button disabled={retryDisabled} onClick={onImport} type="button" variant="default">
                    {copy.retry}
                </Button>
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
            <TabsList className="bg-app-fill rounded-app-lg w-full p-1 group-data-horizontal/tabs:h-11">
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
    onImport: () => void;
    onStartOver: () => void;
    restored: boolean;
    /** The frozen plan's rows, when a failed write waits to be replayed. */
    retryCount: number | null;
    /** A resumed send or a ledger still loading would leave the recovered record incomplete. */
    startOverDisabled: boolean;
    store: DraftStore;
}) {
    const copy = useIntlayer("dashboard-import");
    const { columns, flow, review, steps, title } = copy;
    const reviewCopy = useIntlayer("dashboard-import-review");
    const { rail: railCopy } = useIntlayer("dashboard-import-app");
    const { money } = useDisplayFormat();
    const { ledger } = useDashboard();
    const navigate = useNavigate();
    const fromData = useContext(ImportOriginContext);
    const [filter, setFilter] = useState<Filter>("all");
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
    const stepsRail = useImportSteps(draft.source, "review");
    const fileMeta = useFileMeta(model.rows, model.rows.length, {
        n: stepsRail.findIndex((step) => step.state === "current") + 1,
        total: stepsRail.length,
    });
    const account =
        accountId === null ? null : (openAccounts(ledger.books).find((row) => row.localId === accountId) ?? null);
    const held = accountId === null ? null : heldBalance(ledger, accountId);
    const projection = held === null || accountId === null ? null : projectBalance(held, currency, rows);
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
    const picked = model.rows.filter((row) => chosen.has(row.index));
    const selectable = visible.filter((row) => row.duplicate === null);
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

    const select = (row: ModelRow, on: boolean) => {
        setSelected((indexes) =>
            on ? [...new Set([...indexes, row.index])] : indexes.filter((index) => index !== row.index)
        );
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
        setBulk(true);
        setSelected([]);
        setFilter("all");
        setPage(0);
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
        if (projection && accountId !== null) {
            rememberProjection(draft.id, accountId, projection);
        }
        onImport();
    };

    const railSteps = stepsRail;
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

    const rail = (
        <Rail
            balance={railBalance}
            facts={railFacts}
            file={{
                mark: <Glyph className="text-muted-foreground flex-none" icon={SOURCE_ICON[draft.source]} size={26} />,
                meta: fileMeta.meta,
                name: fileLabel(draft),
            }}
            steps={railSteps}
            summary={{ meta: fileMeta.summaryMeta, name: fileLabel(draft) }}
        />
    );

    const selectedNet = netTotals(picked);
    const tabsToolbar = (
        <ReviewToolbar
            bulk={bulk}
            editLocked={editLocked}
            entering={entering}
            filter={effective}
            mixed={mixed}
            money={money}
            onApplyCategory={applyCategory}
            onExitBulk={exitBulk}
            onFilter={switchFilter}
            onLeaveOut={leaveOut}
            pickedCount={picked.length}
            selectedNet={selectedNet}
            shared={shared}
            tabs={tabs}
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
        <ImportPage>
            <ImportBar
                back={
                    <Button
                        aria-label={copy.back.value}
                        className="-ms-2 size-11 flex-none"
                        disabled={failed || lost}
                        onClick={cancel}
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
                        <span className="@min-[56rem]:hidden">{steps.review}</span>
                    </>
                }
            >
                <Button
                    className="text-app-ink max-sm:min-h-11"
                    disabled={failed || lost}
                    onClick={cancel}
                    size="sm"
                    type="button"
                    variant="ghost"
                >
                    {copy.cancel}
                </Button>
            </ImportBar>
            <div className="flex min-w-0 flex-col @min-[56rem]:flex-row @min-[56rem]:items-start @min-[56rem]:gap-6">
                {rail}
                <section className="min-w-0 flex-1">
                    <div className="border-app-rule hidden min-h-[52px] items-center justify-between gap-4 border-b pb-3 @min-[56rem]:flex">
                        <h2 className="text-app-heading leading-6 font-semibold">{steps.review}</h2>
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
                    <div className={bulk ? "mt-1" : "mt-2"}>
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
                </section>
            </div>
        </ImportPage>
    );
}

function netToneLabel(net: number) {
    if (net === 0) {
        return "";
    }
    return net > 0 ? "text-app-income" : "text-app-danger-text";
}
