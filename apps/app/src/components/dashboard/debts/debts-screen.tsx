import { useEventListener, useOnChange, useOnMount } from "@outlayr/shared/lifecycle";
import { useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import type { ReactNode } from "react";
import { useIntlayer } from "react-intlayer";

import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { PageBar } from "@/components/dashboard/shell/page-bar";
import { Button } from "@/components/ui/button";
import { Empty, EmptyContent, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { viewTransition } from "@/lib/motion";
import { cn } from "@/lib/utils";

import { useRowKeys } from "../recurring/use-row-keys";
import {
    BookControls,
    BookList,
    EmptyDebts,
    EmptyTab,
    KpiBand,
    MissingRateBanner,
    NewDebtButton,
    settledDue,
    TABS,
} from "./book";
import type { Sort, Tab } from "./book";
import { DebtFlowsProvider } from "./debt-flows";
import { useDebtFlows } from "./flow-context";
import { DebtInspector } from "./inspector";
import { dueRows, rowSections } from "./model";
import type { DebtsModel, DueRow } from "./model";
import { useDebts } from "./parts";
import { NextThirtyDays, PhoneWindowFooter } from "./rail";
import type { DebtsSearch, SetDebtsSearch } from "./search";

const NOOP: SetDebtsSearch = () => undefined;
const EMPTY_SEARCH: DebtsSearch = {};
const EMPTY_COUNTS: Record<Tab, number> = { open: 0, owesYou: 0, settled: 0, youOwe: 0 };

const openRowsOf = (model: DebtsModel) => [...model.owesYou, ...model.youOwe, ...model.cards];

const rowsIn = (which: Tab, due: readonly DueRow[], settled: readonly DueRow[]): DueRow[] => {
    if (which === "settled") {
        return [...settled];
    }
    if (which === "owesYou") {
        return due.filter((item) => item.account.standing === "owesYou");
    }
    if (which === "youOwe") {
        return due.filter((item) => item.account.standing === "youOwe");
    }
    // An overpaid card is money coming back, so it belongs under Owes you, never under Open.
    return due.filter((item) => !(item.account.card && item.account.standing === "owesYou"));
};

const visibleOpener = (id: string) => {
    const all = [...document.querySelectorAll<HTMLElement>(`[data-recurring-opener="${CSS.escape(id)}"]`)];
    return all.find((each) => each.getClientRects().length > 0 && each.closest("[inert]") === null) ?? null;
};

const visibleList = () => {
    const lists = [...document.querySelectorAll<HTMLElement>("[data-recurring-list]")];
    return lists.find((each) => each.getClientRects().length > 0) ?? null;
};

const openerOf = (id: string) => visibleOpener(id) ?? visibleList();

function DebtsBody({ search, setSearch }: { search: DebtsSearch; setSearch: SetDebtsSearch }) {
    const { ledger } = useDashboard();
    const { title, v2 } = useIntlayer("dashboard-debts");
    const { model, rows: accounts } = useDebts();
    const { open } = useDebtFlows();
    const navigate = useNavigate();
    const due = dueRows(ledger, openRowsOf(model), ledger.today);
    const settled = settledDue(model.settled);
    const [sort, setSort] = useState<Sort>("due");
    const [step, setStep] = useState<1 | -1 | undefined>(undefined);
    const empty = due.length + settled.length === 0;

    const tabOf = (id: string | undefined): Tab | null => {
        if (id === undefined) {
            return null;
        }
        if (settled.some((item) => item.account.account.id === id)) {
            return "settled";
        }
        const item = due.find((each) => each.account.account.id === id);
        if (!item) {
            return null;
        }
        return item.account.card && item.account.standing === "owesYou" ? "owesYou" : "open";
    };
    const resolvedTab = tabOf(search.debt);
    const clearStale = () => {
        if (search.debt !== undefined && resolvedTab === null) {
            setSearch({ debt: null }, { replace: true });
        }
        return undefined;
    };
    useOnMount(clearStale);
    useOnChange([search.debt, resolvedTab], clearStale);

    const rowsInTab = (which: Tab): DueRow[] => rowsIn(which, due, settled);
    const preferredTab: Tab = TABS.find((each) => each === search.tab) ?? "open";
    const tab =
        resolvedTab !== null && !rowsInTab(preferredTab).some((item) => item.account.account.id === search.debt)
            ? resolvedTab
            : preferredTab;
    const counts: Record<Tab, number> = empty
        ? { ...EMPTY_COUNTS }
        : {
              open: rowsInTab("open").length,
              owesYou: rowsInTab("owesYou").length,
              settled: rowsInTab("settled").length,
              youOwe: rowsInTab("youOwe").length,
          };
    const dockRows = rowsInTab(tab);
    const openRow =
        search.debt === undefined ? null : (dockRows.find((item) => item.account.account.id === search.debt) ?? null);
    const order = rowSections(dockRows, sort, tab === "settled", ledger.today).flatMap((section) =>
        section.rows.map((item) => item.account.account.id)
    );
    const at = openRow === null ? -1 : order.indexOf(openRow.account.account.id);
    const onStep =
        order.length > 1 && at !== -1
            ? (by: 1 | -1) => {
                  const id = order[(at + by + order.length) % order.length];
                  if (id !== undefined) {
                      setStep(by);
                      setSearch({ debt: id }, { replace: true });
                  }
              }
            : null;
    const close = () => {
        setStep(undefined);
        setSearch({ debt: null });
    };
    const openDebt = (row: DueRow["account"]) => {
        if (row.card) {
            void navigate({
                params: { accountId: row.account.id },
                to: "/accounts/$accountId",
                viewTransition: viewTransition("push-left"),
            });
            return;
        }
        setStep(undefined);
        setSearch({ debt: row.account.id });
    };
    const onTab = (next: Tab) => {
        setStep(undefined);
        const keepsDock =
            openRow !== null && rowsInTab(next).some((item) => item.account.account.id === openRow.account.account.id);
        setSearch(
            { debt: keepsDock && openRow !== null ? openRow.account.account.id : null, tab: next },
            {
                replace: true,
            }
        );
    };
    useRowKeys(openRow === null);
    useEventListener(
        (listener: (event: KeyboardEvent) => void) => {
            window.addEventListener("keydown", listener);
            return () => window.removeEventListener("keydown", listener);
        },
        (event) => {
            if (openRow === null || onStep === null) {
                return;
            }
            const { key, target } = event;
            if (
                event.defaultPrevented ||
                event.metaKey ||
                event.ctrlKey ||
                event.altKey ||
                event.isComposing ||
                (target instanceof Element &&
                    (target.closest("input, textarea, select, [contenteditable=true]") !== null ||
                        document.querySelector(
                            "[role=menu], [data-slot=dialog-content], [data-slot=alert-dialog-content], [data-slot=drawer-popup]"
                        ) !== null))
            ) {
                return;
            }
            const direction = key.toLowerCase();
            if (direction === "j" || direction === "k") {
                event.preventDefault();
                onStep(direction === "j" ? 1 : -1);
            }
        }
    );
    const position =
        openRow !== null && at !== -1 ? v2.position({ at: String(at + 1), total: String(order.length) }) : null;
    const showRail = due.length > 0 && openRow === null;
    const onPlan = (row: DueRow) => {
        open({ accountId: row.account.account.id, kind: "plan" });
    };
    let listContent: ReactNode;
    if (empty) {
        listContent = <EmptyDebts />;
    } else if (dockRows.length === 0) {
        listContent = <EmptyTab counts={counts} onTab={onTab} tab={tab} />;
    } else {
        listContent = (
            <BookList
                onOpen={openDebt}
                rows={dockRows}
                selected={openRow?.account.account.id ?? null}
                sort={sort}
                tab={tab}
                today={ledger.today}
            />
        );
    }
    return (
        <>
            <main className="app-page-in @container min-h-dvh min-w-0 px-3.5 pb-5 sm:px-6 sm:pb-6">
                <div className={cn("flex min-h-dvh min-w-0 flex-col", openRow !== null && "xl:pe-[408px]")}>
                    <div className="border-app-rule border-b">
                        <PageBar title={title}>{empty ? null : <NewDebtButton />}</PageBar>
                    </div>
                    <MissingRateBanner model={model} />
                    <KpiBand model={model} />
                    <BookControls counts={counts} onSort={setSort} onTab={onTab} sort={sort} tab={tab} />
                    <div className={cn("grid min-w-0 gap-6", showRail && "xl:grid-cols-[minmax(0,1fr)_minmax(0,30%)]")}>
                        <div className="min-w-0">{listContent}</div>
                        {showRail ? <NextThirtyDays rows={due} /> : null}
                    </div>
                </div>
                {!empty && due.length > 0 ? <PhoneWindowFooter rows={due} /> : null}
            </main>
            <DebtInspector
                accounts={accounts}
                onClose={close}
                onPlan={onPlan}
                onStep={onStep}
                openerOf={openerOf}
                position={position}
                row={openRow}
                step={step}
            />
        </>
    );
}

export function DebtsScreen({
    search = EMPTY_SEARCH,
    setSearch = NOOP,
}: {
    search?: DebtsSearch;
    setSearch?: SetDebtsSearch;
}) {
    return (
        <DebtFlowsProvider>
            <DebtsBody search={search} setSearch={setSearch} />
        </DebtFlowsProvider>
    );
}

export function DebtsLoadError({ onRetry }: { onRetry?: () => void } = {}) {
    const { book, title } = useIntlayer("dashboard-debts");
    const retry =
        onRetry ??
        (() => {
            window.location.reload();
        });
    return (
        <main className="@container min-h-dvh min-w-0 px-3.5 pb-6 sm:px-6">
            <div className="border-app-rule border-b">
                <div className="flex min-h-16 items-center py-3">
                    <h1 className="text-app-heading truncate font-semibold">{title}</h1>
                </div>
            </div>
            <Empty className="gap-4 border-0 p-0 pt-20">
                <EmptyHeader className="gap-2">
                    <EmptyTitle className="text-app-title font-semibold tracking-tight">{book.loadError}</EmptyTitle>
                </EmptyHeader>
                <EmptyContent className="w-auto max-w-none">
                    <Button onClick={retry} type="button" variant="outline">
                        {book.retry}
                    </Button>
                </EmptyContent>
            </Empty>
        </main>
    );
}
