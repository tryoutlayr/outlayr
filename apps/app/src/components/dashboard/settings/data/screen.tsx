import AlertCircleIcon from "@hugeicons/core-free-icons/AlertCircleIcon";
import Download04Icon from "@hugeicons/core-free-icons/Download04Icon";
import FolderOpenIcon from "@hugeicons/core-free-icons/FolderOpenIcon";
import Upload04Icon from "@hugeicons/core-free-icons/Upload04Icon";
import { HugeiconsIcon } from "@hugeicons/react";
import { isoDay, wallNoon } from "@outlayr/money/ledger-zone";
import { transactionsToCsv } from "@outlayr/money/transaction-csv";
import { useOnMount, useTimers } from "@outlayr/shared/lifecycle";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useLoaderData, useNavigate, useRouteContext, useSearch } from "@tanstack/react-router";
import { useId, useRef, useState } from "react";
import type { DragEvent, ReactNode } from "react";
import { useIntlayer } from "react-intlayer";

import { useLedgerDb } from "@/components/dashboard/accounts/flows";
import { Empty } from "@/components/dashboard/home/empty";
import { useDateFormat } from "@/components/dashboard/home/format";
import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { useLedgerCommitter } from "@/components/dashboard/shell/ledger-committer";
import { MerchantTile } from "@/components/ledger/tiles";
import { Button } from "@/components/ui/button";
import { DateField } from "@/components/ui/date-field";
import { Field, FieldLabel } from "@/components/ui/field";
import { FormError } from "@/components/ui/form-error";
import { Input } from "@/components/ui/input";
import { LoadError, StaleLine, useKeptFailure } from "@/components/ui/load-error";
import { Progress } from "@/components/ui/progress";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { RecoveryStatus, useRecovery } from "@/components/ui/recovery";
import type { RecoveryFailure } from "@/components/ui/recovery";
import { Select, SelectContent, SelectIcon, SelectItem, SelectTrigger } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { SwapText } from "@/components/ui/swap-text";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { toast } from "@/components/ui/toast";
import { seededCategories } from "@/lib/category-writes";
import { shiftPeriodKey } from "@/lib/dashboard-series-period";
import { endRequest, followErasure, startErasure, stopAsking } from "@/lib/erasure";
import { isErasing, keepPageFor, takeErased } from "@/lib/erasure-mark";
import { addDays } from "@/lib/ledger";
import { useDisplayFormat } from "@/lib/ledger-settings";
import { pushRows } from "@/lib/ledger-write";
import { useOwnsLedger } from "@/lib/profile-registry";
import { settleJob } from "@/lib/settle";

import { usePresetLabel } from "../categories/preset-label";
import { settingsNotices } from "../categories/write";
import { SettingsConfirmDialog, SettingsDialogFrame } from "../dialog-footer";
import { SectionHead, SettingRow, SettingsSection, Tray } from "../parts";
import {
    archiveFileName,
    archiveProblem,
    archivePushes,
    archiveRowCount,
    buildArchive,
    csvFileName,
    deletedEntries,
    eraseRows,
    inRange,
    parseArchive,
    restoreEntryRows,
    serializeArchive,
} from "./model";
import type { ArchiveDocument, ArchiveProblem, EraseScope, PulledRow, Range, RangeKey } from "./model";
import { DATA_TABS } from "./tabs";
import { download, pullRows } from "./write";

const DELETED_TABLES = [
    "transactions",
    "installmentPlans",
    "installments",
    "outsidePayments",
    "installmentAllocations",
    "transfers",
] as const;
const DELETED_KEY = ["settings.deletedEntries"];
const nowMs = () => Date.now();
const monthLabel = (key: string) =>
    new Intl.DateTimeFormat(undefined, { month: "long", timeZone: "UTC" }).format(wallNoon(`${key}-15`));
const PLACEHOLDER_ROWS: readonly PulledRow[] = ["a", "b", "c"].map((localId) => ({
    deletedAt: 0,
    fields: { amount: 10_000, date: 0, income: false, note: "Placeholder" },
    localId,
    restoredAt: null,
    table: "transactions",
    updatedAt: 0,
}));

const useLiveEntries = () => {
    const { ledger } = useDashboard();
    return ledger.books.transactions.filter((row) => row.deletedAt === null);
};

const FileTile = () => (
    <span className="bg-app-fill text-app-muted rounded-app-sm flex size-7 shrink-0 items-center justify-center">
        <HugeiconsIcon icon={FolderOpenIcon} size={16} />
    </span>
);

function RadioRow({ hint, label, value }: { hint?: ReactNode; label: ReactNode; value: string }) {
    const id = useId();
    return <SettingRow hint={hint} label={label} labelFor={id} leading={<RadioGroupItem id={id} value={value} />} />;
}

/** Its own hook so switching between CSV and archive doesn't refilter and reserialize every entry. */
function useExportCsv(entries: ReturnType<typeof useLiveEntries>, range: Range) {
    const { ledger } = useDashboard();
    const { today } = ledger;
    const nameOf = new Map(ledger.books.categories.map((row) => [row.localId, row.name]));
    const complete = range.key !== "custom" || (range.from !== "" && range.to !== "" && range.from <= range.to);
    const picked = (complete ? entries.filter((row) => inRange(row.date, range, today, ledger.offsetAt)) : [])
        .toSorted((a, b) => b.date - a.date)
        .map((row) => ({
            amount: row.amount,
            categoryName: nameOf.get(row.categoryId ?? "") ?? null,
            currency: row.currency,
            date: new Date(row.date),
            exchangeRate: row.exchangeRate ?? null,
            exchangeRateType: row.exchangeRateType ?? null,
            income: row.income,
            note: row.note,
        }));
    return {
        body: transactionsToCsv(picked, ledger.currency),
        count: picked.length,
        first: picked.at(-1)?.date.getTime(),
        last: picked[0]?.date.getTime(),
    };
}

const RANGE_KEYS = ["all", "year", "month", "lastMonth", "custom"] as const;
const isRangeKey = (value: string): value is RangeKey => RANGE_KEYS.some((key) => key === value);

interface RangePreset {
    from: string;
    key: RangeKey;
    label: string;
    to: string;
}

function RangeSettings({
    ceiling,
    csvFirst,
    csvLast,
    earliest,
    fromInvalid,
    isArchive,
    onFrom,
    onKey,
    onTo,
    presets,
    range,
    reversed,
    setFromInvalid,
    setToInvalid,
    toInvalid,
    today,
}: {
    ceiling: string;
    csvFirst: number | undefined;
    csvLast: number | undefined;
    earliest: string;
    fromInvalid: boolean;
    isArchive: boolean;
    onFrom: (day: string) => void;
    onKey: (key: string) => void;
    onTo: (day: string) => void;
    presets: readonly RangePreset[];
    range: Range;
    reversed: boolean;
    setFromInvalid: (invalid: boolean) => void;
    setToInvalid: (invalid: boolean) => void;
    toInvalid: boolean;
    today: string;
}) {
    const copy = useIntlayer("dashboard-data").export;
    const { ledger } = useDashboard();
    const date = useDateFormat();
    let currentLabel: string = copy.allTime.value;
    if (range.key === "custom") {
        currentLabel = copy.custom.value;
    } else {
        const preset = presets.find((each) => each.key === range.key);
        if (preset) {
            currentLabel = preset.label;
        }
    }
    let rangeAction: ReactNode = null;
    if (!isArchive && csvFirst !== undefined && csvLast !== undefined) {
        rangeAction = (
            <span className="font-app-mono tabular-nums">
                {date.day(isoDay(csvFirst, ledger.offsetAt(csvFirst)))} -{" "}
                {date.day(isoDay(csvLast, ledger.offsetAt(csvLast)))}
            </span>
        );
    }
    return (
        <SettingsSection action={rangeAction} title={isArchive ? copy.archive : copy.range}>
            {isArchive ? (
                <SettingRow
                    key="archive"
                    hint={
                        <>
                            <span className="block">{copy.wholeLedger}</span>
                            <span className="block">{copy.photosOut}</span>
                        </>
                    }
                    label={copy.archive}
                    leading={<FileTile />}
                />
            ) : (
                <>
                    <SettingRow field="data.range" label={copy.range}>
                        <Select
                            variant="spacious"
                            onValueChange={(next) => {
                                if (next !== null) {
                                    onKey(String(next));
                                }
                            }}
                            value={range.key}
                        >
                            <SelectTrigger aria-label={copy.range.value} className="max-w-full min-w-36 max-sm:h-11">
                                <span className="text-app-body min-w-0 flex-1 truncate">{currentLabel}</span>
                                <SelectIcon />
                            </SelectTrigger>
                            <SelectContent>
                                {presets.map((preset) => (
                                    <SelectItem key={preset.key} value={preset.key}>
                                        {preset.label}
                                    </SelectItem>
                                ))}
                                <SelectItem value="custom">{copy.custom}</SelectItem>
                            </SelectContent>
                        </Select>
                    </SettingRow>
                    {range.key === "custom" ? (
                        <>
                            <SettingRow label={copy.from}>
                                <div className="w-44 max-sm:w-full">
                                    <DateField
                                        ariaLabel={copy.from.value}
                                        invalid={fromInvalid}
                                        max={ceiling}
                                        min={earliest}
                                        onInvalid={setFromInvalid}
                                        onValue={onFrom}
                                        rail={false}
                                        value={range.from || today}
                                    />
                                </div>
                            </SettingRow>
                            <SettingRow label={copy.to}>
                                <div className="w-44 max-sm:w-full">
                                    <DateField
                                        ariaLabel={copy.to.value}
                                        invalid={toInvalid}
                                        max={ceiling}
                                        min={earliest}
                                        onInvalid={setToInvalid}
                                        onValue={onTo}
                                        rail={false}
                                        value={range.to || today}
                                    />
                                </div>
                            </SettingRow>
                            {reversed ? (
                                <div className="border-app-rule border-b py-2.5">
                                    <FormError>{copy.invalidRange}</FormError>
                                </div>
                            ) : null}
                        </>
                    ) : null}
                </>
            )}
        </SettingsSection>
    );
}

function ExportActions({
    busy,
    count,
    disabled,
    failed,
    failure,
    isArchive,
    now,
    onRetry,
    onSave,
    recoveryBlocked,
}: {
    busy: boolean;
    count: number;
    disabled: boolean;
    failed: boolean;
    failure: RecoveryFailure | null;
    isArchive: boolean;
    now: Date;
    onRetry: () => void;
    onSave: () => void;
    recoveryBlocked: boolean;
}) {
    const copy = useIntlayer("dashboard-data").export;
    let label: ReactNode = isArchive ? copy.exportArchive : copy.exportCsv;
    if (busy) {
        label = copy.preparing;
    }
    return (
        <div className="border-app-rule flex min-w-0 flex-wrap items-center justify-between gap-3 border-t py-3">
            <span className="text-app-muted text-app-label min-w-0">
                {isArchive ? <span className="break-all">{archiveFileName(now)}</span> : copy.entries({ count })}
            </span>
            <span className="flex min-w-0 flex-wrap items-center justify-end gap-2">
                {failed ? <FormError>{copy.failed}</FormError> : null}
                <RecoveryStatus failure={failure} onRetry={onRetry} />
                <Button
                    aria-busy={busy || undefined}
                    className="max-sm:h-11"
                    disabled={busy || disabled || recoveryBlocked}
                    onClick={onSave}
                    size="sm"
                    type="button"
                >
                    <HugeiconsIcon icon={Download04Icon} size={16} />
                    {label}
                </Button>
            </span>
        </div>
    );
}

function ExportTab() {
    const copy = useIntlayer("dashboard-data").export;
    const { ledger } = useDashboard();
    const entries = useLiveEntries();
    const recovery = useRecovery();
    const [format, setFormat] = useState<string | null>("csv");
    const [range, setRange] = useState<Range>({ from: "", key: "all", to: "" });
    const [busy, setBusy] = useState(false);
    const [failed, setFailed] = useState(false);
    const [fromInvalid, setFromInvalid] = useState(false);
    const [toInvalid, setToInvalid] = useState(false);
    const [now] = useState(() => new Date());
    const { today } = ledger;
    const year = today.slice(0, 4);
    const monthKey = today.slice(0, 7);
    const monthStart = `${monthKey}-01`;
    let earliestAt: number | null = null;
    let latestAt: number | null = null;
    for (const row of entries) {
        if (earliestAt === null || row.date < earliestAt) {
            earliestAt = row.date;
        }
        if (latestAt === null || row.date > latestAt) {
            latestAt = row.date;
        }
    }
    const earliest = earliestAt === null ? today : isoDay(earliestAt, ledger.offsetAt(earliestAt));
    const latest = latestAt === null ? today : isoDay(latestAt, ledger.offsetAt(latestAt));
    const ceiling = latest > today ? latest : today;
    const nextMonthStart = `${shiftPeriodKey(monthKey, 1)}-01`;
    const presets: readonly RangePreset[] = [
        { from: "", key: "all", label: copy.allTime.value, to: "" },
        { from: `${year}-01-01`, key: "year", label: year, to: `${year}-12-31` },
        { from: monthStart, key: "month", label: monthLabel(monthKey), to: addDays(nextMonthStart, -1) },
        {
            from: `${shiftPeriodKey(monthKey, -1)}-01`,
            key: "lastMonth",
            label: monthLabel(shiftPeriodKey(monthKey, -1)),
            to: addDays(monthStart, -1),
        },
    ];
    const csvRange: Range =
        range.key === "custom"
            ? range
            : {
                  from: presets.find((preset) => preset.key === range.key)?.from ?? "",
                  key: range.key,
                  to: presets.find((preset) => preset.key === range.key)?.to ?? "",
              };
    const csv = useExportCsv(entries, csvRange);
    const isArchive = format === "archive";
    const reversed = range.key === "custom" && range.from !== "" && range.to !== "" && range.from > range.to;
    const rangeInvalid = reversed || fromInvalid || toInvalid;
    const disabled = !isArchive && (csv.count === 0 || rangeInvalid);
    const setKey = (next: string) => {
        if (!isRangeKey(next)) {
            return;
        }
        recovery.clear();
        setFailed(false);
        setFromInvalid(false);
        setToInvalid(false);
        if (next === "custom") {
            setRange((current) => ({
                from: current.from || monthStart,
                key: "custom",
                to: current.to || today,
            }));
            return;
        }
        setRange({ from: "", key: next, to: "" });
    };
    const save = () => {
        if (isArchive) {
            if (busy || recovery.limited) {
                return;
            }
            setBusy(true);
            setFailed(false);
            recovery.clear();
            return settleJob(
                async () => {
                    const document = buildArchive(await pullRows(), nowMs());
                    download(archiveFileName(now), serializeArchive(document), "application/json");
                },
                {
                    done: () => setBusy(false),
                    failed: (error) => {
                        if (recovery.fail(error)) {
                            return;
                        }
                        setFailed(true);
                        toast.error(copy.failed.value);
                    },
                }
            );
        }
        if (disabled) {
            return;
        }
        setFailed(false);
        recovery.clear();
        download(csvFileName(now), csv.body, "text/csv;charset=utf-8");
    };
    return (
        <Tray>
            <SettingsSection field="data.format" title={copy.format}>
                <RadioGroup
                    aria-label={copy.format.value}
                    className="gap-0"
                    onValueChange={(next) => {
                        recovery.clear();
                        setFailed(false);
                        setFormat(next);
                    }}
                    value={format}
                >
                    <RadioRow hint={copy.csvHint} label={copy.csv} value="csv" />
                    <RadioRow hint={copy.archiveHint} label={copy.archive} value="archive" />
                </RadioGroup>
            </SettingsSection>
            <RangeSettings
                ceiling={ceiling}
                csvFirst={csv.first}
                csvLast={csv.last}
                earliest={earliest}
                fromInvalid={fromInvalid}
                isArchive={isArchive}
                onFrom={(next) => {
                    recovery.clear();
                    setFailed(false);
                    setRange((current) => ({ ...current, from: next }));
                }}
                onKey={setKey}
                onTo={(next) => {
                    recovery.clear();
                    setFailed(false);
                    setRange((current) => ({ ...current, to: next }));
                }}
                presets={presets}
                range={range}
                reversed={reversed}
                setFromInvalid={setFromInvalid}
                setToInvalid={setToInvalid}
                toInvalid={toInvalid}
                today={today}
            />
            <ExportActions
                busy={busy}
                count={csv.count}
                disabled={disabled}
                failed={failed}
                failure={recovery.failure}
                isArchive={isArchive}
                now={now}
                onRetry={save}
                onSave={save}
                recoveryBlocked={recovery.blocked}
            />
            {isArchive ? null : (
                <SettingsSection title={copy.notInFile}>
                    <SettingRow label={copy.leftOut} />
                    {(
                        [
                            [copy.leftNotes, copy.inArchive],
                            [copy.leftPhotos, copy.photosOut],
                            [copy.leftLooks, copy.inArchive],
                            [copy.leftSchedules, copy.inArchive],
                        ] as const
                    ).map(([label, note]) => (
                        <SettingRow key={label.value} label={label}>
                            <span className="text-app-muted text-app-label text-end">{note}</span>
                        </SettingRow>
                    ))}
                </SettingsSection>
            )}
        </Tray>
    );
}

function RestoreTab({ onExport }: { onExport: () => void }) {
    const { ownerOnly, restore: copy, tabs } = useIntlayer("dashboard-data");
    const owned = useOwnsLedger();
    const { dbClient } = useRouteContext({ from: "__root__" });
    const queryClient = useQueryClient();
    const { ledger } = useDashboard();
    const { books } = ledger;
    const entries = useLiveEntries();
    const input = useRef<HTMLInputElement>(null);
    const [problem, setProblem] = useState<{ kind: ArchiveProblem; name: string } | null>(null);
    const [picked, setPicked] = useState<{ document: ArchiveDocument; name: string } | null>(null);
    const [confirming, setConfirming] = useState(false);
    const [restoring, setRestoring] = useState(false);
    const [failed, setFailed] = useState(false);
    const [completed, setCompleted] = useState(false);
    const [over, setOver] = useState(false);
    const [progress, setProgress] = useState({ done: 0, total: 0 });

    const read = async (file: File | undefined) => {
        if (!file) {
            return;
        }
        const text = await file.text();
        const nextProblem = archiveProblem(text);
        const document = nextProblem === null ? parseArchive(text) : null;
        setFailed(false);
        setProblem(nextProblem ? { kind: nextProblem, name: file.name } : null);
        setPicked(document && nextProblem === null ? { document, name: file.name } : null);
        setConfirming(false);
    };
    const onDrop = (event: DragEvent) => {
        event.preventDefault();
        setOver(false);
        void read(event.dataTransfer.files[0]);
    };
    const replace = () => {
        if (owned !== true || !picked || restoring) {
            return;
        }
        setConfirming(false);
        setRestoring(true);
        setFailed(false);
        const restored = settleJob(
            async () => {
                const now = nowMs();
                const pushes = archivePushes(picked.document, await pullRows(), now);
                if (pushes === null) {
                    setProblem({ kind: "wrong", name: picked.name });
                    setPicked(null);
                    return;
                }
                setProgress({ done: 0, total: pushes.length });
                await pushRows(dbClient, pushes, (done) => setProgress({ done, total: pushes.length }), now);
                await queryClient.invalidateQueries({ queryKey: DELETED_KEY });
                setPicked(null);
                setCompleted(true);
                toast.success(copy.done.value);
            },
            {
                done: () => setRestoring(false),
                failed: () => {
                    setFailed(true);
                    toast.error(copy.failed.value);
                },
            }
        );
        return keepPageFor(restored);
    };
    const chooser = (
        <input
            accept=".json,application/json"
            aria-label={copy.choose.value}
            className="hidden"
            onChange={(event) => {
                void read(event.target.files?.[0]);
                event.target.value = "";
            }}
            ref={input}
            type="file"
        />
    );
    const counts = [
        [copy.transactions, entries.length],
        [copy.categories, books.categories.filter((row) => row.deletedAt === null).length],
        [copy.budgets, books.budgets.filter((row) => row.deletedAt === null).length],
        [copy.accounts, books.accounts.filter((row) => row.deletedAt === null).length],
    ] as const;
    let problemText: { body: ReactNode; title: ReactNode } | null = null;
    if (problem !== null) {
        if (problem.kind === "newer") {
            problemText = { body: copy.newerBody, title: copy.newerTitle };
        } else if (problem.kind === "empty") {
            problemText = { body: copy.emptyArchiveBody, title: copy.emptyArchiveTitle };
        } else {
            problemText = { body: copy.badBody, title: copy.badTitle };
        }
    }
    const percent = progress.total > 0 ? Math.round((progress.done / progress.total) * 100) : 0;
    let ledgerStatus: ReactNode = copy.notChanged;
    if (restoring) {
        ledgerStatus = copy.beingReplaced;
    } else if (completed) {
        ledgerStatus = copy.replaced;
    }
    const showDrop = owned === true && problem === null && picked === null && !restoring;
    return (
        <>
            <Tray>
                <SettingsSection field="data.restoreEverything" title={copy.title}>
                    {chooser}
                    {problem && problemText ? (
                        <SettingRow
                            hint={problemText.body}
                            label={
                                <span className="flex min-w-0 flex-col">
                                    <span className="text-app-warn flex items-center gap-1.5">
                                        <HugeiconsIcon icon={AlertCircleIcon} size={15} />
                                        {problemText.title}
                                    </span>
                                    <span className="text-app-muted text-app-label mt-0.5 font-normal break-all">
                                        {problem.name}
                                    </span>
                                </span>
                            }
                        >
                            <Button
                                className="max-sm:h-11"
                                onClick={() => input.current?.click()}
                                size="sm"
                                variant="outline"
                            >
                                {copy.another}
                            </Button>
                        </SettingRow>
                    ) : null}
                    {restoring ? (
                        <div className="border-app-rule flex min-w-0 flex-col gap-2 border-b py-3">
                            <span className="flex flex-wrap items-baseline justify-between gap-2">
                                <span className="text-app-body min-w-0 font-medium break-all">
                                    {copy.restoringRows({ count: picked ? archiveRowCount(picked.document) : 0 })}
                                </span>
                                <span className="font-app-mono tabular-nums">
                                    {progress.done} / {progress.total}
                                </span>
                            </span>
                            <Progress aria-label={copy.beingReplaced.value} className="w-full" value={percent} />
                            <span className="text-app-muted text-app-label">{copy.keepOpen}</span>
                        </div>
                    ) : null}
                    {picked && !restoring ? (
                        <>
                            <SettingRow
                                hint={`${archiveRowCount(picked.document)} ${copy.rows.value}`}
                                label={<span className="break-all">{picked.name}</span>}
                                leading={<FileTile />}
                            >
                                <Button
                                    className="max-sm:h-11"
                                    onClick={() => input.current?.click()}
                                    size="sm"
                                    variant="outline"
                                >
                                    {copy.another}
                                </Button>
                                <Button
                                    className="max-sm:h-11"
                                    disabled={restoring}
                                    onClick={() => setConfirming(true)}
                                    size="sm"
                                    variant="destructive"
                                >
                                    {copy.replace}
                                </Button>
                            </SettingRow>
                            {failed ? (
                                <div className="border-app-rule border-b py-2.5">
                                    <FormError>{copy.failed}</FormError>
                                </div>
                            ) : null}
                        </>
                    ) : null}
                    {owned === false ? (
                        <p className="text-app-muted text-app-label py-3 leading-[1.45]">{ownerOnly}</p>
                    ) : null}
                    {showDrop ? (
                        <div
                            className={`rounded-app-md mt-1 flex flex-col items-center gap-1 border border-dashed px-4 py-8 text-center transition-colors duration-(--duration-app-press) ${
                                over ? "border-app-tint bg-app-fill/60" : "border-app-strong"
                            }`}
                            onDragLeave={() => setOver(false)}
                            onDragOver={(event) => {
                                event.preventDefault();
                                setOver(true);
                            }}
                            onDrop={onDrop}
                        >
                            <HugeiconsIcon className="text-app-muted mb-1" icon={Upload04Icon} size={20} />
                            <span className="text-app-body text-app-ink font-medium">{copy.drop}</span>
                            <Button
                                variant="ghost"
                                className="mt-2 max-sm:h-11"
                                data-setting-field="data.restoreChoose"
                                onClick={() => input.current?.click()}
                                size="sm"
                                type="button"
                            >
                                {copy.choose}
                            </Button>
                            <span className="text-app-muted text-app-label mt-1 max-w-md leading-[1.45]">
                                {copy.intro}
                            </span>
                        </div>
                    ) : null}
                </SettingsSection>
                <SettingsSection action={ledgerStatus} title={copy.ledger}>
                    {counts.map(([label, count]) => (
                        <SettingRow key={label.value} label={label}>
                            <span className="font-app-mono tabular-nums">{count}</span>
                        </SettingRow>
                    ))}
                    <div className="border-app-rule flex flex-wrap items-center justify-between gap-3 border-t py-3">
                        <span className="text-app-muted text-app-label min-w-0">{copy.exportFirst}</span>
                        <Button className="max-sm:h-11" onClick={onExport} size="sm" variant="outline">
                            <HugeiconsIcon icon={Download04Icon} size={16} />
                            {tabs.export}
                        </Button>
                    </div>
                </SettingsSection>
            </Tray>
            <SettingsConfirmDialog
                action={copy.replace}
                body={copy.confirmBody({ count: picked ? archiveRowCount(picked.document) : 0 })}
                cancel={copy.cancel}
                onAction={replace}
                onOpenChange={setConfirming}
                open={confirming}
                title={copy.confirmTitle}
                tone="destructive"
            />
        </>
    );
}

function DeletedTab() {
    const copy = useIntlayer("dashboard-data").deleted;
    const committer = useLedgerCommitter(settingsNotices);
    const queryClient = useQueryClient();
    const { ledger } = useDashboard();
    const { money } = useDisplayFormat();
    const date = useDateFormat();
    const query = useDeletedRows();
    const accounts = useDeletedAccounts();
    const firstLoad = useKeptFailure(query.error, query.isPending);
    const [busyId, setBusyId] = useState<string | null>(null);
    const list = deletedEntries(query.data ?? [], accounts);
    const categoryNames = new Map(ledger.books.categories.map((row) => [row.localId, row.name]));
    const restore = async (id: string) => {
        if (busyId !== null) {
            return;
        }
        if (isErasing()) {
            toast.error(copy.failed.value);
            return;
        }
        const rows = query.data ?? [];
        const push = restoreEntryRows(rows, id, accounts, nowMs());
        if (push.length === 0) {
            toast.error(copy.failed.value);
            return;
        }
        setBusyId(id);
        const lifted = new Set(push.map((row) => `${row.table}:${row.localId}`));
        const saved = await committer.commit(push, { failed: copy.failed.value });
        if (!saved) {
            setBusyId(null);
            return;
        }
        queryClient.setQueryData<readonly PulledRow[]>(DELETED_KEY, (current) =>
            current?.filter((row) => !lifted.has(`${row.table}:${row.localId}`))
        );
        toast.success(copy.restored.value);
        setBusyId(null);
        void queryClient.invalidateQueries({ queryKey: DELETED_KEY });
    };
    const failure = query.error ?? new Error("The deleted entries did not load");
    if (query.data === undefined && firstLoad.error) {
        return (
            <SettingsSection title={copy.title}>
                <LoadError
                    error={firstLoad.error}
                    kind="dock"
                    onRetry={() => query.refetch()}
                    retrying={firstLoad.retrying}
                    title={copy.loadFailed}
                    works={copy.works}
                />
            </SettingsSection>
        );
    }
    const loading = query.isPending;
    const rows = loading ? PLACEHOLDER_ROWS : list;
    return (
        <SettingsSection
            action={
                loading || list.length === 0 ? null : <span className="font-app-mono tabular-nums">{list.length}</span>
            }
            title={copy.title}
        >
            {query.isError ? (
                <StaleLine
                    at={query.dataUpdatedAt}
                    error={failure}
                    onRetry={() => query.refetch()}
                    retrying={query.isFetching}
                    works={copy.works}
                />
            ) : null}
            {list.length === 0 && !loading ? (
                <Empty body={copy.emptyBody} kind="list" title={copy.emptyTitle} />
            ) : (
                <Table aria-label={copy.title.value} className="max-md:table-fixed">
                    <TableHeader>
                        <TableRow className="hover:bg-transparent">
                            <TableHead className="ps-0">{copy.merchant}</TableHead>
                            <TableHead className="max-md:hidden">{copy.category}</TableHead>
                            <TableHead className="max-lg:hidden">{copy.account}</TableHead>
                            <TableHead className="max-lg:hidden">{copy.date}</TableHead>
                            <TableHead className="max-md:hidden">{copy.deletedOn}</TableHead>
                            <TableHead align="end" className="max-sm:hidden">
                                {copy.amount}
                            </TableHead>
                            <TableHead className="w-24 pe-0" />
                        </TableRow>
                    </TableHeader>
                    <TableBody>
                        {rows.map((row) => {
                            if (loading) {
                                return (
                                    <TableRow className="hover:bg-transparent" key={row.localId}>
                                        <TableCell className="ps-0">
                                            <span className="flex items-center gap-2.5">
                                                <Skeleton className="rounded-app-sm size-8 shrink-0" />
                                                <Skeleton className="h-4 w-24" />
                                            </span>
                                        </TableCell>
                                        <TableCell className="max-md:hidden">
                                            <Skeleton className="h-4 w-16" />
                                        </TableCell>
                                        <TableCell className="max-lg:hidden">
                                            <Skeleton className="h-4 w-16" />
                                        </TableCell>
                                        <TableCell className="max-lg:hidden">
                                            <Skeleton className="h-4 w-14" />
                                        </TableCell>
                                        <TableCell className="max-md:hidden">
                                            <Skeleton className="h-4 w-14" />
                                        </TableCell>
                                        <TableCell align="end" className="max-sm:hidden">
                                            <Skeleton className="ms-auto h-4 w-14" />
                                        </TableCell>
                                        <TableCell className="pe-0" />
                                    </TableRow>
                                );
                            }
                            const note = String(row.fields.note ?? "");
                            const category = categoryNames.get(String(row.fields.categoryId));
                            const amount = money(
                                Number(row.fields.amount),
                                String(row.fields.currency ?? ledger.currency)
                            );
                            const signed = (
                                <span
                                    className={`font-app-mono tabular-nums ${row.fields.income ? "text-app-income" : "text-app-spend"}`}
                                >
                                    {row.fields.income ? amount : `-${amount}`}
                                </span>
                            );
                            const busy = busyId === row.localId;
                            return (
                                <TableRow className="h-12 max-sm:h-auto" key={row.localId}>
                                    <TableCell className="ps-0 align-middle">
                                        <span className="flex min-w-0 items-center gap-2.5">
                                            <MerchantTile name={note} />
                                            <span className="min-w-0">
                                                <span className="block font-medium wrap-anywhere">{note}</span>
                                                <span className="text-app-muted text-app-caption block md:hidden">
                                                    {copy.deletedOn}{" "}
                                                    {date.day(
                                                        isoDay(row.deletedAt ?? 0, ledger.offsetAt(row.deletedAt ?? 0))
                                                    )}
                                                </span>
                                                <span className="block sm:hidden">{signed}</span>
                                            </span>
                                        </span>
                                    </TableCell>
                                    <TableCell className="text-app-muted max-md:hidden">{category}</TableCell>
                                    <TableCell className="text-app-muted max-lg:hidden">
                                        {ledger.accounts.get(String(row.fields.accountId))?.name}
                                    </TableCell>
                                    <TableCell className="text-app-muted max-lg:hidden">
                                        {date.day(
                                            isoDay(Number(row.fields.date), ledger.offsetAt(Number(row.fields.date)))
                                        )}
                                    </TableCell>
                                    <TableCell className="text-app-muted max-md:hidden">
                                        {date.day(isoDay(row.deletedAt ?? 0, ledger.offsetAt(row.deletedAt ?? 0)))}
                                    </TableCell>
                                    <TableCell align="end" className="max-sm:hidden">
                                        {signed}
                                    </TableCell>
                                    <TableCell align="end" className="pe-0">
                                        <Button
                                            aria-label={`${copy.restore.value} ${note}`}
                                            className="max-sm:h-11"
                                            disabled={busyId !== null}
                                            onClick={() => {
                                                void restore(row.localId);
                                            }}
                                            size="sm"
                                            type="button"
                                            variant="ghost"
                                        >
                                            <SwapText swapKey={busy}>{busy ? copy.restoring : copy.restore}</SwapText>
                                        </Button>
                                    </TableCell>
                                </TableRow>
                            );
                        })}
                    </TableBody>
                </Table>
            )}
            {list.length > 0 ? (
                <p className="border-app-rule text-app-muted text-app-label border-t py-3 leading-[1.45]">
                    {copy.footer}
                </p>
            ) : null}
        </SettingsSection>
    );
}

type EraseChoice = EraseScope | "everything";

/** Past this the server is still at it and needs no page, so the dialog lets go. */
const ERASE_WAIT_MS = 30_000;

function useEraseCopy(choice: EraseChoice) {
    const { erase: copy } = useIntlayer("dashboard-data");
    const count = useLiveEntries().length;
    return {
        budgets: {
            action: copy.eraseBudgetsAction,
            body: copy.confirmBudgetsBody,
            label: copy.transactionsAndBudgets,
            title: copy.confirmBudgetsTitle,
        },
        everything: {
            action: copy.eraseEverythingAction,
            body: copy.confirmEverythingBody,
            label: copy.everything,
            title: copy.confirmEverythingTitle,
        },
        transactions: {
            action: copy.confirmAction({ count }),
            body: copy.confirmTransactionsBody,
            label: copy.transactionsOnly,
            title: copy.confirmTransactionsTitle,
        },
    }[choice];
}

/** Erases all the person has, on the server. Answers what to tell them when it did not start, or null. */
function useEraseEverything() {
    const { erase: copy } = useIntlayer("dashboard-data");
    const { erased } = useIntlayer("profiles");
    const timers = useTimers();
    const categoryLabel = usePresetLabel();
    const db = useLedgerDb();
    const userId = useLoaderData({ from: "/_account/_app", select: (loaded) => loaded.userId });
    return async (onStarted: () => void) => {
        if (userId === undefined) {
            return copy.notStarted;
        }
        const starters = seededCategories(categoryLabel).map(({ localId, name }) => ({
            id: localId,
            name: name ?? "",
        }));
        const at = await startErasure(userId, starters);
        if (at === "refused") {
            return copy.notStarted;
        }
        if (at === "unanswered") {
            return copy.unanswered;
        }
        onStarted();
        const followed = followErasure(at, true, { categoryLabel, db, profileName: erased.value, userId }).catch(
            () => undefined
        );
        await Promise.race([
            followed,
            new Promise((resolve) => {
                timers.after(ERASE_WAIT_MS, () => resolve(undefined));
            }),
        ]);
        stopAsking();
        toast(copy.stillErasing.value);
        return null;
    };
}

function EraseBody({
    busy,
    choice,
    onBusy,
    onClose,
}: {
    busy: boolean;
    choice: EraseChoice;
    onBusy: (busy: boolean) => void;
    onClose: () => void;
}) {
    const { erase: copy, restore: restoreCopy } = useIntlayer("dashboard-data");
    const { action, body, title } = useEraseCopy(choice);
    const eraseEverything = useEraseEverything();
    const committer = useLedgerCommitter(settingsNotices);
    const queryClient = useQueryClient();
    const owned = useOwnsLedger();
    const [typed, setTyped] = useState("");
    const [failed, setFailed] = useState<ReactNode>(null);
    const [started, setStarted] = useState(false);
    const formId = useId();
    const cancel = useRef<HTMLButtonElement>(null);
    const word = copy.word.value;
    useOnMount(() => endRequest);
    const erase = async () => {
        if (owned !== true || busy) {
            return;
        }
        onBusy(true);
        setFailed(null);
        if (choice === "everything") {
            const problem = await eraseEverything(() => setStarted(true));
            if (problem === null) {
                onClose();
                return;
            }
            setFailed(problem);
            onBusy(false);
            return;
        }
        const rows = await pullRows().catch(() => null);
        if (rows === null || !(await committer.commit(eraseRows(rows, choice, nowMs())))) {
            committer.notify({ failed: true, text: copy.failed.value });
            setFailed(copy.failed);
            onBusy(false);
            return;
        }
        void queryClient.invalidateQueries({ queryKey: DELETED_KEY });
        toast.success(copy.erased.value);
        onClose();
    };
    return (
        <SettingsDialogFrame
            description={body}
            descriptionClassName="whitespace-pre-line"
            footer={
                <>
                    <Button disabled={busy} onClick={onClose} ref={cancel} type="button" variant="secondary">
                        {restoreCopy.cancel}
                    </Button>
                    <Button
                        aria-busy={busy || undefined}
                        disabled={typed !== word || busy}
                        form={formId}
                        type="submit"
                        variant="destructive"
                    >
                        <SwapText swapKey={busy}>{busy ? copy.erasing : action}</SwapText>
                    </Button>
                </>
            }
            initialFocus={() => cancel.current}
            onOpenChange={(next, details) => {
                if (busy) {
                    details.cancel();
                } else if (!next) {
                    onClose();
                }
            }}
            open
            role="alertdialog"
            showCloseButton={false}
            title={title}
        >
            <form
                className="flex min-w-0 flex-col gap-3"
                id={formId}
                onSubmit={(event) => {
                    event.preventDefault();
                    if (typed === word && !busy) {
                        void erase();
                    }
                }}
            >
                <div data-setting-field="data.erase.word">
                    <Field className="min-w-0 gap-1.5" data-invalid={(typed !== "" && typed !== word) || undefined}>
                        <FieldLabel htmlFor={`${formId}-word`}>
                            <span>
                                {copy.typeBefore} <span className="text-destructive">{word}</span> {copy.typeAfter}
                            </span>
                        </FieldLabel>
                        <Input
                            autoComplete="off"
                            id={`${formId}-word`}
                            onChange={(event) => setTyped(event.target.value)}
                            placeholder={word}
                            value={typed}
                        />
                    </Field>
                </div>
                {failed ? <FormError>{failed}</FormError> : null}
                {started ? <output className="text-app-muted text-app-label">{copy.stillErasing}</output> : null}
            </form>
        </SettingsDialogFrame>
    );
}

function EraseDialog({
    busy,
    choice,
    onBusy,
    onClose,
    open,
}: {
    busy: boolean;
    choice: EraseChoice;
    onBusy: (busy: boolean) => void;
    onClose: () => void;
    open: boolean;
}) {
    if (!open) {
        return null;
    }
    return <EraseBody busy={busy} choice={choice} onBusy={onBusy} onClose={onClose} />;
}

function EraseTab({ onExport }: { onExport: () => void }) {
    const { erase: copy, ownerOnly } = useIntlayer("dashboard-data");
    const count = useLiveEntries().length;
    const owned = useOwnsLedger();
    const inPersonal = useLoaderData({ from: "/_account/_app", select: (loaded) => loaded.profileId === null });
    const [choice, setChoice] = useState<EraseChoice>("transactions");
    const { action, label } = useEraseCopy(choice);
    const [open, setOpen] = useState(false);
    const [busy, setBusy] = useState(false);
    let footer: ReactNode = inPersonal ? copy.footer : copy.profileFooter;
    if (owned === false) {
        footer = ownerOnly;
    }
    useOnMount(() => {
        if (takeErased()) {
            toast.success(copy.erased.value);
        }
    });
    return (
        <>
            <Tray>
                <SettingsSection
                    action={
                        <span className="flex items-center gap-1.5">
                            <span className="font-app-mono tabular-nums">{count}</span>
                            {copy.logged}
                        </span>
                    }
                    title={copy.title}
                >
                    <RadioGroup
                        aria-label={copy.title.value}
                        className="gap-0"
                        disabled={owned === false}
                        onValueChange={(next) => {
                            if (next === "transactions" || next === "budgets" || next === "everything") {
                                setChoice(next);
                            }
                        }}
                        value={choice}
                    >
                        <RadioRow hint={copy.transactionsOnlyHint} label={copy.transactionsOnly} value="transactions" />
                        {inPersonal ? (
                            <RadioRow hint={copy.everythingHint} label={copy.everything} value="everything" />
                        ) : (
                            <RadioRow
                                hint={copy.transactionsAndBudgetsHint}
                                label={copy.transactionsAndBudgets}
                                value="budgets"
                            />
                        )}
                    </RadioGroup>
                    <p className="border-app-rule text-app-muted text-app-label border-t py-3 leading-[1.45]">
                        {footer}
                    </p>
                </SettingsSection>
                <SettingsSection title={copy.before}>
                    <SettingRow hint={copy.archiveHint} label={copy.archive} leading={<FileTile />}>
                        <Button className="max-sm:h-11" onClick={onExport} size="sm" variant="outline">
                            <HugeiconsIcon icon={Download04Icon} size={16} />
                            {copy.export}
                        </Button>
                    </SettingRow>
                    <div className="border-app-rule flex flex-wrap items-center justify-between gap-3 border-t py-3">
                        <span className="text-app-body min-w-0 font-medium">{label}</span>
                        <Button
                            className="max-sm:h-11"
                            disabled={owned !== true || (choice === "transactions" && count === 0)}
                            onClick={() => {
                                setBusy(false);
                                setOpen(true);
                            }}
                            size="sm"
                            type="button"
                            variant="destructive"
                        >
                            {action}
                        </Button>
                    </div>
                </SettingsSection>
            </Tray>
            <EraseDialog busy={busy} choice={choice} onBusy={setBusy} onClose={() => setOpen(false)} open={open} />
        </>
    );
}

const useDeletedRows = () => useQuery({ queryFn: () => pullRows(DELETED_TABLES), queryKey: DELETED_KEY });

function useDeletedAccounts() {
    const { accounts } = useDashboard().ledger.books;
    return new Set(accounts.filter((row) => row.deletedAt !== null).map((row) => row.localId));
}

export function DataSettings() {
    const settingsCopy = useIntlayer("dashboard-settings");
    const dataCopy = useIntlayer("dashboard-data");
    const { tabs } = dataCopy;
    const search: { tab?: (typeof DATA_TABS)[number] } = useSearch({ strict: false });
    const navigate = useNavigate();
    const tab = search.tab ?? "export";
    const open = (next: (typeof DATA_TABS)[number]) =>
        navigate({ replace: true, search: { tab: next }, to: "/settings/data" });
    return (
        <Tray>
            <SectionHead
                action={
                    <Button
                        className="max-sm:h-11"
                        render={<Link search={{ from: "data" }} to="/import/file" />}
                        size="sm"
                        variant="outline"
                    >
                        {dataCopy.import}
                    </Button>
                }
                title={settingsCopy.sections.data}
            />
            <Tabs
                className="min-w-0"
                onValueChange={(next) => {
                    const found = DATA_TABS.find((name) => name === next);
                    if (found) {
                        open(found);
                    }
                }}
                value={tab}
            >
                <TabsList
                    aria-label={settingsCopy.sections.data.value}
                    className="border-app-rule flex w-full flex-wrap justify-start gap-x-5 rounded-none border-b bg-transparent p-0 shadow-none group-data-horizontal/tabs:h-auto sm:gap-6"
                    indicatorClassName="bg-app-ink"
                    variant="line"
                >
                    {DATA_TABS.map((name) => (
                        <TabsTrigger
                            className="text-app-label text-app-muted data-selected:text-app-ink hover:text-app-ink h-10 w-auto flex-none rounded-none border-0 bg-transparent px-0 font-medium shadow-none"
                            data-setting-field={`data.${name}`}
                            key={name}
                            value={name}
                        >
                            {tabs[name]}
                        </TabsTrigger>
                    ))}
                </TabsList>
            </Tabs>
            <div data-motion="dissolve" key={tab}>
                {tab === "export" ? <ExportTab /> : null}
                {tab === "restore" ? <RestoreTab onExport={() => open("export")} /> : null}
                {tab === "deleted" ? <DeletedTab /> : null}
                {tab === "erase" ? <EraseTab onExport={() => open("export")} /> : null}
            </div>
        </Tray>
    );
}
