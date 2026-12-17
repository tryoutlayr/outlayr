import Settings02Icon from "@hugeicons/core-free-icons/Settings02Icon";
import { HugeiconsIcon } from "@hugeicons/react";
import { Link } from "@tanstack/react-router";
import { createContext, useContext, useDeferredValue } from "react";
import type { ReactNode } from "react";
import { useIntlayer } from "react-intlayer";
import { toast } from "sonner";

import { useLedgerDb } from "@/components/dashboard/accounts/flows";
import { useSeedName } from "@/components/dashboard/recurring/data";
import { useAccountName, useChargeMoney, useDay } from "@/components/dashboard/recurring/parts";
import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { Button } from "@/components/ui/button";
import { useDisplayFormat, useMetaValue, writeSettings } from "@/lib/ledger-settings";
import { RECURRING_KEY, recurringBookOf, recurringModel } from "@/lib/recurring";

import { SEEN_KEY, feedOf, isUnread, noticesOf } from "./notices";
import type { Feed, Notice } from "./notices";

interface Notices {
    /** Null until the full ledger lands: a light one cannot see charges missed further back. */
    feed: Feed | null;
    markSeen: () => void;
}

const NoticesContext = createContext<Notices>({ feed: null, markSeen: () => undefined });

export const useNotices = () => useContext(NoticesContext);

export function NoticesProvider({ children }: { children: ReactNode }) {
    // Every write re-runs the recurring model, 20 to 60ms, so the badge catches up after the click paints.
    const ledger = useDeferredValue(useDashboard().ledger);
    const rawBook = useMetaValue(RECURRING_KEY);
    const rawSeen = useMetaValue(SEEN_KEY);
    const nameOf = useSeedName(ledger);
    const db = useLedgerDb();
    const failed = useIntlayer("dashboard-shell").notifications.seenFailed.value;
    const retry = useIntlayer("dashboard-settings").frame.retry.value;
    const book = recurringBookOf(rawBook);
    const feed: Feed | null =
        ledger.opening === null ? feedOf(noticesOf(ledger, recurringModel(ledger, book, nameOf)), rawSeen) : null;
    const unread = feed?.unread ?? 0;
    const markSeen = () => {
        if (unread === 0) {
            return;
        }
        const value = String(Date.now());
        const attempt = () => {
            writeSettings(db, { [SEEN_KEY]: value }).catch(() => {
                toast.error(failed, {
                    action: {
                        label: retry,
                        onClick: attempt,
                    },
                    duration: 10_000,
                });
            });
        };
        attempt();
    };
    const value = { feed, markSeen };
    // oxlint-disable-next-line react/jsx-no-constructed-context-values -- the compiler memoizes this value, and useMemo is banned here.
    return <NoticesContext value={value}>{children}</NoticesContext>;
}

export function UnreadChip({ count }: { count: number }) {
    if (count === 0) {
        return null;
    }
    return (
        <span className="bg-app-count text-app-on-count text-app-caption rounded-app-xs font-app-mono px-1.5 leading-5 font-medium tabular-nums">
            {count}
        </span>
    );
}

export function UnreadDot() {
    return <span className="bg-app-tint ring-app-bg absolute top-0 right-0 size-2 rounded-full ring-2" aria-hidden />;
}

function NoticeRow({ notice, onNavigate, unread }: { notice: Notice; onNavigate: () => void; unread: boolean }) {
    const { ledger } = useDashboard();
    const { notifications } = useIntlayer("dashboard-shell");
    const charge = useChargeMoney();
    const accountName = useAccountName();
    const { money } = useDisplayFormat();
    const { day } = useDay();
    const today = notice.day === ledger.today;
    const when = today ? null : day(notice.day, ledger.today);
    const amount =
        notice.kind === "recurring" ? charge.plain(notice.schedule.worth) : money(notice.amount, notice.plan.currency);
    const title =
        notice.kind === "recurring"
            ? (today ? notifications.dueToday : notifications.overdue)({ name: notice.schedule.name })
            : (today ? notifications.installmentDueToday : notifications.installmentOverdue)({
                  name: notice.plan.name,
              });
    const detail =
        notice.kind === "recurring"
            ? accountName(notice.schedule.seed.accountId)
            : notifications.progress({ count: notice.plan.count, paid: notice.plan.paidCount });
    const account = notice.kind === "installment" ? notice.plan.account.name : "";
    const meta = [detail, account].filter((part) => part !== "").join(" · ");
    const row =
        "app-notice-row hover:bg-app-highlight relative flex min-h-12 items-start gap-3 py-2 pr-3 pl-5 outline-none focus-visible:bg-app-highlight";
    return notice.kind === "recurring" ? (
        <Link className={row} onClick={onNavigate} to="/recurring">
            {unread ? <span className="bg-app-tint absolute top-5 left-1.5 size-1.5 rounded-full" /> : null}
            <span className="min-w-0 flex-1">
                <span className={`text-app-body block wrap-anywhere ${unread ? "font-medium" : "font-normal"}`}>
                    {title}
                </span>
                {meta === "" && when === null ? null : (
                    <span className="text-app-muted text-app-label mt-0.5 flex flex-wrap items-center gap-x-2">
                        {when === null ? null : <span>{when}</span>}
                        {meta === "" ? null : <span>{meta}</span>}
                    </span>
                )}
            </span>
            <span className="font-app-mono text-app-body shrink-0 font-medium tabular-nums">{amount}</span>
        </Link>
    ) : (
        <Link className={row} onClick={onNavigate} params={{ planId: notice.plan.id }} to="/installments/$planId">
            {unread ? <span className="bg-app-tint absolute top-5 left-1.5 size-1.5 rounded-full" /> : null}
            <span className="min-w-0 flex-1">
                <span className={`text-app-body block wrap-anywhere ${unread ? "font-medium" : "font-normal"}`}>
                    {title}
                </span>
                {meta === "" && when === null ? null : (
                    <span className="text-app-muted text-app-label mt-0.5 flex flex-wrap items-center gap-x-2">
                        {when === null ? null : <span>{when}</span>}
                        {meta === "" ? null : <span>{meta}</span>}
                    </span>
                )}
            </span>
            <span className="font-app-mono text-app-body shrink-0 font-medium tabular-nums">{amount}</span>
        </Link>
    );
}

function Loading() {
    const { notifications } = useIntlayer("dashboard-shell");
    return (
        <output aria-label={notifications.loading.value} className="flex flex-col py-2">
            {[0, 1, 2].map((bone) => (
                <span className="flex min-h-12 items-center gap-3 pr-3 pl-5" key={bone}>
                    <span className="flex flex-1 flex-col gap-1.5">
                        <span className="bg-app-fill rounded-app-xs h-3.5 w-3/5" />
                        <span className="bg-app-fill rounded-app-xs h-3 w-1/4" />
                    </span>
                    <span className="bg-app-fill rounded-app-xs h-3.5 w-12" />
                </span>
            ))}
        </output>
    );
}

function Empty({ onNavigate }: { onNavigate: () => void }) {
    const { notifications } = useIntlayer("dashboard-shell");
    return (
        <div className="flex flex-col items-start gap-3 px-4 py-5">
            <b className="text-app-body font-medium">{notifications.allCaughtUp}</b>
            <Button onClick={onNavigate} render={<Link to="/settings/notifications" />} size="sm" variant="outline">
                {notifications.settings}
            </Button>
        </div>
    );
}

/** `seenAt` is the read mark as it stood when the panel opened, so rows keep their dots while it stays open. */
export function NoticeList({ onNavigate, seenAt }: { onNavigate: () => void; seenAt: number | null }) {
    const { ledger } = useDashboard();
    const { feed } = useNotices();
    const { notifications } = useIntlayer("dashboard-shell");
    if (feed === null) {
        return <Loading />;
    }
    if (feed.notices.length === 0) {
        return <Empty onNavigate={onNavigate} />;
    }
    const sections = [
        { label: notifications.today, notices: feed.notices.filter((notice) => notice.day === ledger.today) },
        { label: notifications.earlier, notices: feed.notices.filter((notice) => notice.day !== ledger.today) },
    ].filter((section) => section.notices.length > 0);
    return (
        <div className="flex flex-col pb-2">
            {sections.map((section) => (
                <section className="flex flex-col" key={section.label.value}>
                    <h3 className="text-app-muted text-app-caption px-4 pt-2 pb-1 font-medium">{section.label}</h3>
                    {section.notices.map((notice) => (
                        <NoticeRow
                            key={notice.id}
                            notice={notice}
                            onNavigate={onNavigate}
                            unread={isUnread(notice, seenAt)}
                        />
                    ))}
                </section>
            ))}
        </div>
    );
}

export function NoticesSettingsLink({ onNavigate }: { onNavigate: () => void }) {
    const { notifications } = useIntlayer("dashboard-shell");
    return (
        <Link
            aria-label={notifications.settings.value}
            className="text-app-muted hover:bg-app-highlight hover:text-app-ink focus-visible:ring-app-tint/25 rounded-app-sm ml-auto flex size-8 shrink-0 items-center justify-center outline-none focus-visible:ring-2"
            onClick={onNavigate}
            to="/settings/notifications"
        >
            <HugeiconsIcon icon={Settings02Icon} size={16} strokeWidth={2} />
        </Link>
    );
}
