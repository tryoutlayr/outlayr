import ArrowDownLeft01Icon from "@hugeicons/core-free-icons/ArrowDownLeft01Icon";
import ArrowUpRight01Icon from "@hugeicons/core-free-icons/ArrowUpRight01Icon";
import { useNavigate } from "@tanstack/react-router";
import { Fragment } from "react";
import type { ReactNode } from "react";
import { useIntlayer } from "react-intlayer";

import { Glyph } from "@/components/dashboard/accounts/glyph";
import { useDateFormat, useWholeMoney } from "@/components/dashboard/home/format";
import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { Button } from "@/components/ui/button";
import { addDays } from "@/lib/ledger";
import { useDisplayFormat } from "@/lib/ledger-settings";
import { viewTransition } from "@/lib/motion";
import { cn } from "@/lib/utils";

import { useDebtFlows } from "./flow-context";
import { askOf, debtAsks, PAY_WINDOW_DAYS, payWindow } from "./model";
import type { DueRow } from "./model";
import { settlesAtOnce } from "./parts";

function Arrow({ inFlow }: { inFlow: boolean }) {
    return (
        <Glyph
            aria-hidden
            className="me-1 inline-block align-[-1px]"
            icon={inFlow ? ArrowDownLeft01Icon : ArrowUpRight01Icon}
            size={14}
        />
    );
}

function exactMoney(exact: boolean, text: string) {
    return `${exact ? "" : "~"}${text}`;
}

function RailRow({ ask, today }: { ask: ReturnType<typeof debtAsks>[number]; today: string }) {
    const { rail, v2 } = useIntlayer("dashboard-debts");
    const date = useDateFormat();
    const { money } = useDisplayFormat();
    const { ledger } = useDashboard();
    const { late } = ask;
    const isToday = !late && ask.day === today;
    let when: ReactNode = "";
    let tone = "";
    if (late) {
        when = v2.late;
        tone = "text-app-danger-text";
    } else if (isToday) {
        when = rail.today;
        tone = "text-muted-foreground";
    } else if (ask.day !== null) {
        when = date.day(ask.day);
    }
    return (
        <div className="flex min-h-[62px] w-full items-center gap-2">
            <span className={cn("dash-figure text-app-label w-[53px] shrink-0", tone)}>{when}</span>
            <span className="flex min-w-0 flex-col">
                <span className="text-app-body truncate font-medium">{ask.name}</span>
                <span className="text-muted-foreground text-app-caption truncate">
                    {ask.owesYou ? rail.youGet : rail.youPay}
                </span>
            </span>
            <span className="dash-figure text-app-label ms-auto shrink-0 font-semibold whitespace-nowrap tabular-nums">
                <Arrow inFlow={ask.owesYou} />
                {exactMoney(ask.exact, money(ask.value, ledger.currency))}
            </span>
        </div>
    );
}

export function NextThirtyDays({ rows }: { rows: readonly DueRow[] }) {
    const { rail, actions, pay, v2 } = useIntlayer("dashboard-debts");
    const { ledger } = useDashboard();
    const { money } = useDisplayFormat();
    const date = useDateFormat();
    const navigate = useNavigate();
    const { open } = useDebtFlows();
    const { today } = ledger;
    const asks = debtAsks(ledger, rows, today);
    const { pay: paySide, get: getSide } = payWindow(ledger, rows, today);
    const [lead] = asks;
    const leadRow = lead === undefined ? undefined : rows.find((row) => row.account.account.id === lead.accountId);
    const leadDay = lead?.day ?? null;
    const leadDue = lead !== undefined && (lead.late || lead.day === today);
    const action = () => {
        if (lead === undefined || leadRow === undefined) {
            return;
        }
        if (lead.card) {
            void navigate({
                params: { accountId: lead.accountId },
                to: "/accounts/$accountId",
                viewTransition: viewTransition("push-left"),
            });
            return;
        }
        open({
            accountId: leadRow.account.account.id,
            amount: askOf(leadRow),
            kind: settlesAtOnce(leadRow.account) ? "settle" : "pay",
        });
    };
    let actionLabel: ReactNode = pay.submitEmpty;
    if (lead?.card) {
        actionLabel = actions.open;
    } else if (lead?.owesYou) {
        actionLabel = actions.gotPaidBack;
    }
    let dueText = "";
    if (leadDue) {
        if (leadDay === today) {
            dueText = rail.dueToday.value;
        } else if (leadDay === null) {
            dueText = v2.late.value;
        } else {
            dueText = rail.dueDay({ date: date.day(leadDay) }).value;
        }
    }
    let leadTone: "late" | "today" | null = null;
    if (lead?.late) {
        leadTone = "late";
    } else if (leadDue) {
        leadTone = "today";
    }
    return (
        <aside className="border-app-rule min-w-0 border-s ps-6 max-xl:hidden">
            <div className="flex min-h-[52px] items-center justify-between gap-3">
                <h2 className="text-app-body font-semibold">{rail.title}</h2>
                <span className="text-muted-foreground text-app-caption whitespace-nowrap">
                    {rail.range({
                        from: date.day(today),
                        to: date.day(addDays(today, PAY_WINDOW_DAYS)),
                    })}
                </span>
            </div>
            <div className="flex flex-col">
                {asks.length === 0 ? (
                    <p
                        className="border-app-rule text-app-body flex min-h-[56px] items-center border-t"
                        data-flow="rail:none"
                    >
                        {v2.nothingDue}
                    </p>
                ) : null}
                {asks.map((ask, index) => {
                    const hot = index === 0 && leadDue;
                    const same = `${ask.accountId}:${ask.day ?? "late"}:${ask.source}`;
                    // Counted from the end, so paying the first one keeps the keys of those behind it.
                    const twins = asks
                        .slice(index + 1)
                        .filter((each) => `${each.accountId}:${each.day ?? "late"}:${each.source}` === same);
                    const key = `rail:${same}:${twins.length}`;
                    const row = (
                        <div
                            className={cn(
                                hot
                                    ? cn(
                                          "rounded-app-sm relative flex min-h-[70px] items-center px-2",
                                          leadTone === "late" &&
                                              "bg-[color-mix(in_oklab,var(--color-app-ink)_4%,transparent)] after:pointer-events-none after:absolute after:inset-0 after:rounded-[inherit] after:shadow-[inset_0_0_0_1px_var(--color-app-danger-text)]",
                                          leadTone === "today" &&
                                              "bg-app-fill after:pointer-events-none after:absolute after:inset-0 after:rounded-[inherit] after:shadow-[inset_0_0_0_1px_var(--color-app-focus)]"
                                      )
                                    : "border-app-rule border-t"
                            )}
                            data-flow={key}
                            key={key}
                        >
                            <RailRow ask={ask} today={today} />
                        </div>
                    );
                    if (!hot) {
                        return row;
                    }
                    return (
                        <Fragment key={key}>
                            {row}
                            <div
                                className="flex min-h-[52px] items-center justify-between gap-2 px-2"
                                data-flow="rail:action"
                            >
                                <span className="text-muted-foreground text-app-caption min-w-0 truncate">
                                    {dueText}
                                </span>
                                <Button onClick={action} size="sm" type="button" variant="outline">
                                    {actionLabel}
                                </Button>
                            </div>
                        </Fragment>
                    );
                })}
                <div
                    className="border-app-rule text-app-label flex min-h-11 items-center justify-between gap-3 border-t"
                    data-flow="rail:get"
                >
                    <span>{rail.youGet}</span>
                    <span className="dash-figure font-medium tabular-nums">
                        {exactMoney(getSide.exact, money(getSide.total, ledger.currency))}
                    </span>
                </div>
                <div
                    className="border-app-rule text-app-label flex min-h-11 items-center justify-between gap-3 border-t"
                    data-flow="rail:pay"
                >
                    <span>{rail.youPay}</span>
                    <span className="dash-figure font-medium tabular-nums">
                        {exactMoney(paySide.exact, money(paySide.total, ledger.currency))}
                    </span>
                </div>
            </div>
        </aside>
    );
}

/** The phone footer keeps both window totals and the late money in one quiet line. */
export function PhoneWindowFooter({ rows }: { rows: readonly DueRow[] }) {
    const { rail, v2 } = useIntlayer("dashboard-debts");
    const { ledger } = useDashboard();
    const { money } = useDisplayFormat();
    const { whole } = useWholeMoney(ledger.currency);
    const { pay: paySide, get: getSide } = payWindow(ledger, rows, ledger.today);
    const lateTotal = paySide.late + getSide.late;
    return (
        <div
            className="border-app-rule text-app-caption flex min-h-[50px] items-center justify-between gap-2 border-t whitespace-nowrap xl:hidden"
            data-flow="window"
        >
            <b className="font-semibold">{rail.thirty}</b>
            <span>
                {rail.youGet}{" "}
                <span className="dash-figure font-medium">
                    {exactMoney(getSide.exact, money(getSide.total, ledger.currency))}
                </span>
            </span>
            <span>
                {rail.youPay}{" "}
                <span className="dash-figure font-medium">
                    {exactMoney(paySide.exact, money(paySide.total, ledger.currency))}
                </span>
            </span>
            {lateTotal > 0 ? (
                <span className="text-app-danger-text font-medium">{`${v2.late} ${whole(lateTotal)}`}</span>
            ) : null}
        </div>
    );
}
