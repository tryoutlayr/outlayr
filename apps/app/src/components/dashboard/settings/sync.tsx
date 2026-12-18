import ReloadIcon from "@hugeicons/core-free-icons/ReloadIcon";
import Tick02Icon from "@hugeicons/core-free-icons/Tick02Icon";
import { HugeiconsIcon } from "@hugeicons/react";
import { Link } from "@tanstack/react-router";
import { useSyncExternalStore } from "react";
import type { ReactNode } from "react";
import { useIntlayer, useLocale } from "react-intlayer";
import { toast } from "sonner";

import { useLedgerCommitter } from "@/components/dashboard/shell/ledger-committer";
import { Button } from "@/components/ui/button";
import { useLedgerBooks } from "@/lib/ledger-db";
import { useDisplayFormat } from "@/lib/ledger-settings";
import { INITIAL_SYNC, readSync, subscribeSync } from "@/lib/sync-status";

import { currentMinute, subscribeMinute } from "./minute";
import { SectionHead, SettingRow, SettingsSection, StatStrip, Tray } from "./parts";

const serverMinute = () => 0;
const serverSync = () => INITIAL_SYNC;

const pad = (value: number) => String(value).padStart(2, "0");

const SYNCED = [
    "entries",
    "transfers",
    "accounts",
    "adjustments",
    "categories",
    "budgets",
    "goals",
    "installments",
    "rules",
    "recurring",
    "photos",
    "settings",
    "records",
] as const;
const LOCAL = ["lock", "notifications", "consent", "look", "reading"] as const;

function Bar({ done, total }: { done: number; total: number }) {
    const percent = Math.min(100, Math.max(0, (done / Math.max(total, 1)) * 100));
    return (
        <span
            aria-hidden
            className="bg-app-fill mt-1.5 block h-1.5 overflow-hidden rounded-full"
            data-setting-field="sync.replication-bar"
        >
            <span
                className="bg-app-ink app-segment-in block h-full rounded-full transition-[width] duration-(--duration-app-dissolve) ease-(--ease-app-dissolve)"
                style={{ width: `${percent}%` }}
            />
        </span>
    );
}

export function Sync() {
    const copy = useIntlayer("dashboard-sync");
    const { sections } = useIntlayer("dashboard-settings");
    const { locale } = useLocale();
    const { clockTime } = useDisplayFormat();
    const committer = useLedgerCommitter();
    const { transactions } = useLedgerBooks();
    const { lastSuperseded, lastSyncedAt, peak, status, waiting } = useSyncExternalStore(
        subscribeSync,
        readSync,
        serverSync
    );
    const now = useSyncExternalStore(subscribeMinute, currentMinute, serverMinute);

    const sendNow = () => {
        committer.resume();
        if (status === "upToDate") {
            toast(copy.sent.value);
        }
    };

    const syncedStat = () => {
        if (lastSyncedAt === null) {
            return { note: copy.thisSession, value: copy.notYet };
        }
        const at = new Date(lastSyncedAt);
        const time = clockTime(`${pad(at.getHours())}:${pad(at.getMinutes())}`);
        const sameDay = at.toDateString() === new Date(now).toDateString();
        const date = at.toLocaleDateString(locale, { day: "numeric", month: "short" });
        return sameDay
            ? { note: at.toLocaleDateString(locale, { day: "numeric", month: "short", weekday: "short" }), value: time }
            : { note: time, value: date };
    };
    const synced = syncedStat();
    const showProgress = status === "syncing" && peak > 0;

    let statusCaption: ReactNode = copy.on;
    let replication: ReactNode = copy.sent;
    let replicationNote: ReactNode = null;
    if (status === "failed") {
        statusCaption = copy.failed;
        replication = copy.unreachable;
        replicationNote = copy.completeHere;
    } else if (status === "syncing") {
        statusCaption = copy.inProgress;
        replication = copy.syncing;
        replicationNote = waiting === 0 ? copy.sent : null;
    } else if (lastSyncedAt === null) {
        replication = copy.notYet;
        replicationNote = copy.thisSession;
    }

    let statusValue: ReactNode = copy.syncing;
    if (status === "upToDate") {
        statusValue = copy.upToDate;
    } else if (status === "failed") {
        statusValue = copy.notSyncing;
    }

    return (
        <Tray>
            <SectionHead
                action={
                    <Button
                        className="max-sm:h-11"
                        data-setting-field="sync.now"
                        disabled={status === "syncing"}
                        onClick={sendNow}
                        size="sm"
                    >
                        <HugeiconsIcon icon={ReloadIcon} size={16} />
                        {copy.syncNow}
                    </Button>
                }
                title={sections.sync}
            />
            <div className="border-app-rule border-b">
                <StatStrip
                    className={lastSuperseded > 0 ? "border-b-0" : undefined}
                    items={[
                        { caption: statusCaption, field: "sync.status", label: copy.status, value: statusValue },
                        { caption: synced.note, field: "sync.lastSynced", label: copy.lastSynced, value: synced.value },
                        {
                            caption: copy.transactions,
                            label: copy.inLedger,
                            value: <span className="font-app-mono tabular-nums">{transactions.length}</span>,
                        },
                        {
                            caption: showProgress ? copy.ofChanges({ count: peak }) : copy.changes,
                            field: "sync.waiting",
                            label: copy.waiting,
                            value: <span className="font-app-mono tabular-nums">{waiting}</span>,
                        },
                    ]}
                />
                {lastSuperseded > 0 ? (
                    <output
                        className="border-app-rule text-app-muted text-app-label block border-t py-2.5"
                        data-setting-field="sync.superseded"
                    >
                        {copy.superseded({ count: lastSuperseded })}
                    </output>
                ) : null}
            </div>
            <SettingsSection
                action={
                    <Button
                        className="max-sm:h-11"
                        nativeButton={false}
                        render={<Link to="/settings/account" />}
                        size="sm"
                        variant="outline"
                    >
                        {copy.viewAccount}
                    </Button>
                }
                title={copy.replication}
            >
                <SettingRow
                    field="sync.replication"
                    hint={
                        showProgress ? (
                            <span className="block">
                                <span className="flex items-baseline justify-between gap-2">
                                    <span className="min-w-0">{copy.syncing}</span>
                                    <span className="font-app-mono tabular-nums">
                                        {copy.progress({ done: peak - waiting, total: peak })}
                                    </span>
                                </span>
                                <Bar done={peak - waiting} total={peak} />
                            </span>
                        ) : (
                            replicationNote
                        )
                    }
                    label={replication}
                />
            </SettingsSection>
            <SettingsSection field="sync.staysOnPhone" title={copy.local.title}>
                {LOCAL.map((key) => (
                    <SettingRow key={key} label={copy.local[key].label} />
                ))}
                <p className="text-app-muted text-app-label border-app-rule border-t py-3 leading-[1.45]">
                    {copy.local.footer}
                </p>
            </SettingsSection>
            <SettingsSection field="sync.whatSyncs" title={copy.synced.title}>
                <ul className="grid min-w-0 grid-cols-1 gap-x-6 gap-y-2.5 py-3 sm:grid-cols-2 lg:grid-cols-3">
                    {SYNCED.map((key) => (
                        <li className="text-app-label flex min-w-0 items-start gap-2.5" key={key}>
                            <HugeiconsIcon
                                className="text-app-muted mt-0.5 shrink-0"
                                icon={Tick02Icon}
                                size={15}
                                strokeWidth={1.8}
                            />
                            <span className="min-w-0">
                                <span className="text-app-ink block font-medium">{copy.synced[key].label}</span>
                                <span className="text-app-muted block leading-[1.45]">{copy.synced[key].hint}</span>
                            </span>
                        </li>
                    ))}
                </ul>
            </SettingsSection>
        </Tray>
    );
}
