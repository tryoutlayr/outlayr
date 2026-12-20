import Undo02Icon from "@hugeicons/core-free-icons/Undo02Icon";
import { isoDay } from "@outlayr/money/ledger-zone";
import { useOnMount, useTimers } from "@outlayr/shared/lifecycle";
import { Link } from "@tanstack/react-router";
import { useRef, useState } from "react";
import type { ReactNode } from "react";
import { useIntlayer } from "react-intlayer";

import { Glyph } from "@/components/dashboard/accounts/glyph";
import { accountRows } from "@/components/dashboard/accounts/model";
import { usePhoneDialog } from "@/components/dashboard/budgets/dialogs/shell";
import { useDateFormat } from "@/components/dashboard/home/format";
import { useDashboard } from "@/components/dashboard/shell/dashboard";
import {
    AlertDialog,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Drawer, DrawerContent, DrawerDescription, DrawerTitle } from "@/components/ui/drawer";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { AppImportResult } from "@/lib/app-import/writes";
import { useDisplayFormat } from "@/lib/ledger-settings";
import { cn } from "@/lib/utils";

import { Rail } from "../rail";
import { useImportHistory, undoable } from "../store";
import { useImportStore } from "../undo";
import { fill, IMPORT_APP_NAMES, planOf, planSize, destinationGaps } from "./model";
import type { Draft, WebImportApp } from "./model";
import {
    ActionBar,
    AppScreen,
    AppSourceMark,
    DraftRail,
    Notice,
    ScreenTitle,
    SectionHead,
    TABLE_BODY,
    TD,
    TH,
} from "./parts";

const CENT = 0.005;

function useStepLabels() {
    const { steps } = useIntlayer("dashboard-import-app");
    return {
        done: steps.done.value,
        overview: steps.overview.value,
        undone: steps.undone.value,
        upload: steps.upload.value,
    };
}

function RollingCount({ value }: { value: number }) {
    const [shown, setShown] = useState(0);
    const timers = useTimers();
    useOnMount(() => {
        if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
            timers.after(0, () => setShown(value));
            return undefined;
        }
        const start = performance.now();
        const tick = (now: number) => {
            const progress = Math.min(1, (now - start) / 360);
            setShown(Math.round(value * (1 - (1 - progress) ** 3)));
            if (progress < 1) {
                timers.frame(tick);
            }
        };
        return timers.frame(tick);
    });
    return (
        <>
            <span aria-hidden="true">{shown.toLocaleString()}</span>
            <span className="sr-only">{value.toLocaleString()}</span>
        </>
    );
}

export function Importing({ draft }: { draft: Draft }) {
    const { importing, steps } = useIntlayer("dashboard-import-app");
    const plan = planOf(draft);
    const count = planSize(plan);
    const app = IMPORT_APP_NAMES[draft.app];
    return (
        <AppScreen
            bar={{
                backDisabled: true,
                onBack: () => undefined,
                phoneTitle: steps.overview,
                title: app,
            }}
            rail={<DraftRail draft={draft} facts={false} />}
        >
            <ScreenTitle className="hidden @min-[56rem]:block">{steps.overview}</ScreenTitle>
            <output aria-busy="true" className="block">
                <Notice detail={importing.body} title={fill(importing.progress.value, { n: count.toLocaleString() })} />
            </output>
        </AppScreen>
    );
}

export function Failed({ draft, onRetry }: { draft: Draft; onRetry: () => void }) {
    const { failed, steps } = useIntlayer("dashboard-import-app");
    const app = IMPORT_APP_NAMES[draft.app];
    return (
        <AppScreen
            bar={{
                backDisabled: true,
                onBack: () => undefined,
                phoneTitle: steps.overview,
                title: app,
            }}
            rail={<DraftRail draft={draft} facts={false} />}
        >
            <ScreenTitle className="hidden @min-[56rem]:block">{steps.overview}</ScreenTitle>
            <div role="alert">
                <Notice
                    action={
                        <Button
                            className="max-sm:min-h-11"
                            data-recovery
                            onClick={onRetry}
                            type="button"
                            variant="default"
                        >
                            {failed.retry}
                        </Button>
                    }
                    title={failed.title}
                />
            </div>
        </AppScreen>
    );
}

function UndoDialog({
    appName,
    count,
    day,
    onConfirm,
    onOpenChange,
    open,
}: {
    appName: string;
    count: number;
    day: string;
    onConfirm: () => void;
    onOpenChange: (open: boolean) => void;
    open: boolean;
}) {
    const { bar, done } = useIntlayer("dashboard-import-app");
    const phone = usePhoneDialog();
    const cancelRef = useRef<HTMLButtonElement>(null);
    const title = fill(done.undoConfirm.value, { app: appName });
    const body = fill(done.undoBody.value, { day, n: count.toLocaleString() });
    const footer = (
        <>
            <Button
                className="max-sm:min-h-11"
                onClick={() => onOpenChange(false)}
                ref={cancelRef}
                size="sm"
                type="button"
                variant="ghost"
            >
                {bar.cancel}
            </Button>
            <Button className="max-sm:min-h-11" onClick={onConfirm} size="default" type="button" variant="destructive">
                {done.undo}
            </Button>
        </>
    );
    if (phone) {
        return (
            <Drawer onOpenChange={onOpenChange} open={open} showSwipeHandle swipeDirection="down">
                <DrawerContent
                    className="app-shell ph-no-capture bg-app-group text-app-ink border-app-rule data-[swipe-direction=down]:rounded-t-app-2xl max-h-[90dvh]"
                    initialFocus={cancelRef}
                >
                    <div className="flex shrink-0 flex-col gap-2 px-5 pt-2 pb-1">
                        <DrawerTitle className="text-app-title text-app-ink text-start leading-6 font-semibold tracking-[-0.01em] wrap-anywhere whitespace-normal">
                            {title}
                        </DrawerTitle>
                        <DrawerDescription className="text-muted-foreground text-app-body text-start leading-5">
                            {body}
                        </DrawerDescription>
                    </div>
                    <div className="flex shrink-0 items-center justify-end gap-2 px-5 pt-4 pb-[max(1.5rem,env(safe-area-inset-bottom))]">
                        {footer}
                    </div>
                </DrawerContent>
            </Drawer>
        );
    }
    return (
        <AlertDialog onOpenChange={onOpenChange} open={open}>
            <AlertDialogContent
                className="bg-app-group border-app-rule rounded-app-2xl w-[448px] max-w-[calc(100%-2rem)] gap-0 border p-0"
                initialFocus={cancelRef}
            >
                <div className="flex flex-col gap-2 px-5 pt-5 pb-2">
                    <AlertDialogTitle>{title}</AlertDialogTitle>
                    <AlertDialogDescription>{body}</AlertDialogDescription>
                </div>
                <div className="flex items-center justify-end gap-2 px-5 py-4">{footer}</div>
            </AlertDialogContent>
        </AlertDialog>
    );
}

interface DoneProps {
    app: WebImportApp;
    at: number;
    draft: Draft;
    entryCount: number;
    imported: AppImportResult;
    onExit: () => void;
    onUndo: () => Promise<boolean>;
    recordId: string | null;
    undone: boolean;
}

export function Done({ app, at, draft, entryCount, imported, onExit, onUndo, recordId, undone }: DoneProps) {
    const { money } = useDisplayFormat();
    const {
        accounts: accountsCopy,
        bar,
        done,
        overview,
        rail: railCopy,
        start: startCopy,
    } = useIntlayer("dashboard-import-app");
    const appName = IMPORT_APP_NAMES[app];
    const date = useDateFormat();
    const { ledger, overview: accountOverview } = useDashboard();
    const store = useImportStore();
    const records = useImportHistory(store);
    const [asking, setAsking] = useState(false);
    const [failed, setFailed] = useState(false);
    const labels = useStepLabels();
    const dayIso = isoDay(at, ledger.offsetAt(at));
    const dayFull = date.full(dayIso);
    const dayShort = date.day(dayIso);
    const rows = accountRows(ledger, accountOverview);
    const checks = Object.entries(imported.expectedBalances).flatMap(([id, expected]) => {
        const row = rows.find((candidate) => candidate.id === id);
        return row ? [{ expected, row }] : [];
    });
    const gaps = destinationGaps(draft);
    const adjustedIds = new Set(
        gaps.flatMap((gap) => {
            if (draft.choices.matchBalances[gap.accountUid] === false) {
                return [];
            }
            const id = gap.destination === null ? undefined : imported.accountKeys[gap.destination];
            return id === undefined ? [] : [id];
        })
    );
    const canUndo = recordId !== null && !undone && undoable(records)?.id === recordId;
    const range =
        draft.analysis.firstDay !== null && draft.analysis.lastDay !== null
            ? fill(overview.range.value, {
                  from: date.day(draft.analysis.firstDay),
                  to: date.full(draft.analysis.lastDay),
              })
            : "";
    const kpis = [
        { label: done.entries, value: entryCount },
        { label: done.accounts, value: imported.accountIds.length },
        { label: done.categories, value: imported.categoryIds.length },
        ...(imported.budgetIds.length > 0 ? [{ label: done.budgets, value: imported.budgetIds.length }] : []),
    ];
    const rail = (
        <Rail
            facts={
                undone
                    ? [
                          { label: railCopy.undone, value: dayFull },
                          { label: railCopy.readBy, value: railCopy.thisDevice },
                      ]
                    : [
                          { label: railCopy.imported, value: dayFull },
                          { label: railCopy.readBy, value: railCopy.thisDevice },
                      ]
            }
            file={{
                mark: <AppSourceMark app={app} size={26} />,
                meta: range,
                name: draft.name,
            }}
            steps={[
                { label: labels.upload, state: "done" },
                { label: labels.overview, state: "done" },
                { label: undone ? labels.undone : labels.done, state: "current" },
            ]}
            summary={{
                meta: undone ? done.undone : fill(overview.entries.value, { n: entryCount.toLocaleString() }),
                name: appName,
            }}
        />
    );
    const historyLink = (
        <Button
            className="max-sm:min-h-11"
            nativeButton={false}
            render={<Link search={{ tab: "history" }} to="/import" />}
            size="sm"
            type="button"
            variant="ghost"
        >
            {bar.history}
        </Button>
    );
    const title = undone ? done.undone : done.title;
    const confirm = async () => {
        setFailed(false);
        // Another tab may have imported since the dialog opened; only the newest standing import can go back.
        if (recordId === null || undoable(store?.snapshot() ?? [])?.id !== recordId) {
            setAsking(false);
            setFailed(true);
            return;
        }
        const ok = await onUndo();
        setAsking(false);
        setFailed(!ok);
    };
    return (
        <AppScreen
            bar={{
                actions: historyLink,
                onBack: onExit,
                phoneTitle: title,
                title: appName,
            }}
            rail={rail}
        >
            <ScreenTitle className="hidden @min-[56rem]:block">{title}</ScreenTitle>
            {undone ? (
                <Notice
                    action={
                        <Button
                            className="max-sm:min-h-11"
                            nativeButton={false}
                            render={<Link to="/transactions" />}
                            variant="default"
                        >
                            {done.openTransactions}
                        </Button>
                    }
                    title={done.undoneMessage}
                />
            ) : (
                <>
                    <div className="border-app-rule bg-app-group rounded-app-2xl border p-5 shadow-(--shadow-app-panel)">
                        <dl className="grid grid-cols-2 gap-4 @min-[44rem]:flex @min-[44rem]:items-stretch @min-[44rem]:gap-0">
                            {kpis.map((kpi, index) => (
                                <div
                                    className={cn(
                                        "min-w-0 @min-[44rem]:flex-1 @min-[44rem]:px-4 @min-[44rem]:py-0",
                                        index === 0 && "@min-[44rem]:ps-0",
                                        index > 0 && "@min-[44rem]:border-app-rule @min-[44rem]:border-s",
                                        index === kpis.length - 1 && "@min-[44rem]:pe-0"
                                    )}
                                    key={kpi.label.value}
                                >
                                    <dt className="text-app-body text-muted-foreground leading-5 font-medium">
                                        {kpi.label}
                                    </dt>
                                    <dd className="dash-figure text-app-figure text-app-ink mt-2 font-semibold tracking-[-0.02em]">
                                        <RollingCount value={kpi.value} />
                                    </dd>
                                </div>
                            ))}
                        </dl>
                    </div>
                    {checks.length > 0 ? (
                        <div className="mt-6 min-w-0">
                            <SectionHead title={accountsCopy.balanceCheck} />
                            <div className="hidden @min-[44rem]:block">
                                <Table>
                                    <TableHeader>
                                        <TableRow className="hover:bg-transparent">
                                            <TableHead className={cn(TH, "w-[28%]")}>{done.account}</TableHead>
                                            <TableHead className={cn(TH, "w-[22%]")}>{appName}</TableHead>
                                            <TableHead className={cn(TH, "w-[22%]")}>
                                                {startCopy.outlayrLabel}
                                            </TableHead>
                                            <TableHead className={cn(TH, "w-[28%]")}>{done.status}</TableHead>
                                        </TableRow>
                                    </TableHeader>
                                    <TableBody className={TABLE_BODY}>
                                        {checks.map(({ expected, row }) => {
                                            const ok = Math.abs(row.balance - expected) < CENT;
                                            let status: ReactNode = adjustedIds.has(row.id)
                                                ? done.adjusted
                                                : done.matches;
                                            let tone = "";
                                            if (!ok) {
                                                status = fill(done.differs.value, {
                                                    amount: money(Math.abs(row.balance - expected), row.currency),
                                                });
                                                tone = "text-app-danger-text";
                                            }
                                            return (
                                                <TableRow className="hover:bg-transparent" key={row.id}>
                                                    <TableCell className={cn(TD, "font-medium wrap-anywhere")}>
                                                        {row.name}
                                                    </TableCell>
                                                    <TableCell className={cn(TD, "dash-figure text-app-label")}>
                                                        {money(expected, row.currency)}
                                                    </TableCell>
                                                    <TableCell className={cn(TD, "dash-figure text-app-label")}>
                                                        {money(row.balance, row.currency)}
                                                    </TableCell>
                                                    <TableCell className={cn(TD, "text-app-label", tone)}>
                                                        {status}
                                                    </TableCell>
                                                </TableRow>
                                            );
                                        })}
                                    </TableBody>
                                </Table>
                            </div>
                            <ul className="@min-[44rem]:hidden">
                                {checks.map(({ expected, row }) => {
                                    const ok = Math.abs(row.balance - expected) < CENT;
                                    let status: ReactNode = adjustedIds.has(row.id) ? done.adjusted : done.matches;
                                    if (!ok) {
                                        status = fill(done.differs.value, {
                                            amount: money(Math.abs(row.balance - expected), row.currency),
                                        });
                                    }
                                    return (
                                        <li
                                            className="border-app-rule flex min-h-[56px] items-center gap-3 border-b px-3 py-2"
                                            key={row.id}
                                        >
                                            <span className="min-w-0 flex-1">
                                                <b className="text-app-body block font-medium wrap-anywhere">
                                                    {row.name}
                                                </b>
                                                <small
                                                    className={cn(
                                                        "text-muted-foreground text-app-caption block",
                                                        !ok && "text-app-danger-text"
                                                    )}
                                                >
                                                    {status}
                                                </small>
                                            </span>
                                            <span className="dash-figure text-app-label text-end">
                                                <span className="block">{money(row.balance, row.currency)}</span>
                                                <span className="text-muted-foreground block">
                                                    {money(expected, row.currency)}
                                                </span>
                                            </span>
                                        </li>
                                    );
                                })}
                            </ul>
                        </div>
                    ) : (
                        <Notice detail={fill(done.noCheck.value, { app: appName })} title={done.noCheckTitle} />
                    )}
                    {canUndo ? (
                        <Notice
                            action={
                                <Button
                                    className="text-app-danger-text gap-1.5 max-sm:min-h-11"
                                    onClick={() => setAsking(true)}
                                    size="sm"
                                    type="button"
                                    variant="outline"
                                >
                                    <Glyph icon={Undo02Icon} size={14} />
                                    {done.undo}
                                </Button>
                            }
                            title={done.undoNotice}
                        />
                    ) : null}
                    {failed ? <Notice detail={done.undoFailedBody} title={done.undoFailedTitle} /> : null}
                    <ActionBar
                        actions={
                            <Button
                                className="max-sm:min-h-11 max-sm:w-full"
                                nativeButton={false}
                                render={<Link to="/transactions" />}
                                variant="default"
                            >
                                {done.openTransactions}
                            </Button>
                        }
                    />
                </>
            )}
            <UndoDialog
                appName={appName}
                count={entryCount}
                day={dayShort}
                onConfirm={confirm}
                onOpenChange={setAsking}
                open={asking}
            />
        </AppScreen>
    );
}
