import PauseIcon from "@hugeicons/core-free-icons/PauseIcon";
import PencilEdit01Icon from "@hugeicons/core-free-icons/PencilEdit01Icon";
import PlayIcon from "@hugeicons/core-free-icons/PlayIcon";
import Tick02Icon from "@hugeicons/core-free-icons/Tick02Icon";
import { Button } from "panelui-web/button";
import { Sheet } from "panelui-web/sheet";
import { useRef, useState } from "react";
import type { ReactNode } from "react";
import { useIntlayer } from "react-intlayer";

import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { AccountTile } from "@/components/ledger/tiles";
import { SheetContent } from "@/components/ui/sheet-content";
import { useDisplayFormat } from "@/lib/ledger-settings";
import { lastPriceChange, nextCharges, perYearOf } from "@/lib/recurring";
import type { HistoryEntry, RecurringModel, Schedule } from "@/lib/recurring";

import { Glyph } from "../accounts/glyph";
import { catalogOf } from "../home/catalog";
import { useWide } from "../insights/use-wide";
import { HeldBadge, nextDayOf } from "./all";
import { PanelBar, DockedKeys } from "./dock";
import type { ScheduleActions } from "./menu";
import { ScheduleMenu } from "./menu";
import {
    CategoryBadge,
    PriceChip,
    ScheduleTile,
    useAccountName,
    useChargeMoney,
    useDay,
    useRepeatText,
    Row,
    Section,
} from "./parts";
import { heldSince } from "./paused";

const NEXT_SHOWN = 4;

function DateAmount({ amount, children, day }: { amount: ReactNode; children?: ReactNode; day: string }) {
    const { ledger } = useDashboard();
    const days = useDay();
    return (
        <div className="text-app-label flex h-9 items-center gap-3 border-b last:border-0">
            <span className="dash-figure w-20 flex-none">{days.day(day, ledger.today)}</span>
            <span className="text-muted-foreground text-app-caption min-w-0">{children}</span>
            <span className="dash-figure ms-auto flex-none text-end">{amount}</span>
        </div>
    );
}

function Body({
    actions,
    model,
    onSkip,
    schedule,
    step,
}: {
    actions: ScheduleActions;
    model: RecurringModel;
    onSkip: (schedule: Schedule) => void;
    schedule: Schedule;
    step?: "next" | "prev";
}) {
    const copy = useIntlayer("dashboard-recurring");
    const { ledger } = useDashboard();
    const catalog = catalogOf(ledger);
    const days = useDay();
    const repeat = useRepeatText();
    const cash = useChargeMoney();
    const { money } = useDisplayFormat();
    const accountName = useAccountName();
    const { chain, seed, state } = schedule;
    const dayText = (day: string) => days.day(day, ledger.today);
    const next = nextDayOf(schedule, ledger.today);
    const history = (model.history.get(schedule.id) ?? []).toSorted((a, b) => a.at - b.at);
    const newestFirst = [...history].reverse();
    const account = catalog.account(seed.accountId);
    const repeats = repeat.short(chain.type, chain.every);
    const change = lastPriceChange(history);
    const charges = state === "active" ? nextCharges(schedule, ledger, NEXT_SHOWN) : [];
    const charged = charges.length * schedule.worth;
    const subtitle = () => {
        if (state === "paused") {
            return copy.drawer.paused({ repeats });
        }
        if (state === "stopped") {
            return copy.drawer.ended({ date: dayText(heldSince(model, schedule)), repeats });
        }
        return next === null ? repeats : copy.drawer.next({ date: dayText(next), repeats });
    };
    // Only a due charge can be logged; the next one would land beside the pending carrier.
    const logCharge = schedule.due.at(-1) ?? null;
    const tone = seed.income ? "text-app-income" : "text-app-spend";
    return (
        <>
            <Sheet.Body className={`w-full min-w-0! pb-2 ${step ? "app-step-in" : ""}`} data-step={step}>
                <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2 pt-1">
                    <div className="flex min-w-0 items-center gap-3">
                        <ScheduleTile name={schedule.name} seed={seed} size="xl" />
                        <div className="min-w-0">
                            <p className="flex min-w-0 items-center gap-2.5">
                                <span className="text-app-title font-semibold wrap-anywhere">{schedule.name}</span>
                                {state === "active" ? null : <HeldBadge state={state} />}
                            </p>
                            <p className="text-muted-foreground text-app-label wrap-anywhere">{subtitle()}</p>
                        </div>
                    </div>
                    <p
                        className={`dash-figure text-app-figure max-sm:text-app-heading flex-none font-semibold whitespace-nowrap ${state === "active" ? tone : "text-muted-foreground"}`}
                    >
                        {cash.signed(schedule.worth, seed.income)}
                    </p>
                </div>
                {change ? (
                    <p className="mt-2 flex flex-wrap items-center gap-2">
                        <PriceChip change={change} income={seed.income} />
                        <span className="text-muted-foreground text-app-caption">
                            {copy.drawer.wasPrice({
                                amount: money(change.before.amount, change.currency),
                                date: dayText(change.latest.day),
                            })}
                            {", "}
                            {change.change > 0
                                ? copy.drawer.perYearMore({
                                      amount: money(
                                          perYearOf(Math.abs(change.change), chain.type, chain.every),
                                          change.currency
                                      ),
                                  })
                                : copy.drawer.perYearLess({
                                      amount: money(
                                          perYearOf(Math.abs(change.change), chain.type, chain.every),
                                          change.currency
                                      ),
                                  })}
                        </span>
                    </p>
                ) : null}
                <div className="mt-4">
                    {seed.accountId === null ? null : (
                        <Row label={copy.fields.account}>
                            {account ? <AccountTile account={account} size="sm" /> : null}
                            <span className="truncate">{accountName(seed.accountId)}</span>
                        </Row>
                    )}
                    <Row label={copy.fields.category}>
                        <CategoryBadge id={seed.categoryId} />
                    </Row>
                    {state === "active" ? (
                        <Row label={copy.fields.perMonth}>
                            <span className="dash-figure">{cash.plain(schedule.perMonth)}</span>
                        </Row>
                    ) : null}
                    <Row label={copy.fields.perYear}>
                        <span className="dash-figure">
                            {cash.plain(perYearOf(schedule.worth, chain.type, chain.every))}
                        </span>
                    </Row>
                    {state === "paused" ? (
                        <>
                            <Row label={copy.fields.pausedSince}>
                                <span className="dash-figure">{dayText(heldSince(model, schedule))}</span>
                            </Row>
                            <Row label={copy.fields.resumes}>
                                <span className="dash-figure">
                                    {schedule.pause?.resumes
                                        ? dayText(schedule.pause.resumes)
                                        : copy.paused.whenIResume}
                                </span>
                            </Row>
                        </>
                    ) : (
                        <Row label={copy.fields.ending}>
                            {chain.endDay === null ? (
                                copy.form.never
                            ) : (
                                <span className="dash-figure">{dayText(chain.endDay)}</span>
                            )}
                        </Row>
                    )}
                </div>
                {charges.length === 0 ? null : (
                    <Section
                        right={<span className="dash-figure text-foreground font-medium">{cash.plain(charged)}</span>}
                        title={copy.fields.nextCharges}
                    >
                        {charges.map((charge) => (
                            <DateAmount amount={cash.plain(schedule.worth)} day={charge.day} key={charge.day}>
                                {days.weekdayShort(charge.day)}
                            </DateAmount>
                        ))}
                    </Section>
                )}
                {newestFirst.length === 0 ? (
                    <p className="text-app-label text-muted-foreground py-3">{copy.drawer.noHistory}</p>
                ) : (
                    <Section
                        right={
                            <>
                                {newestFirst.length === 1
                                    ? copy.chargesOne
                                    : copy.charges({ count: String(newestFirst.length) })}
                                {", "}
                                <span className="text-foreground font-medium">
                                    {cash.plain(newestFirst.reduce((sum, entry) => sum + entry.worth, 0))}
                                </span>
                            </>
                        }
                        title={copy.drawer.chargeHistory}
                    >
                        {newestFirst.map((entry: HistoryEntry) => (
                            <DateAmount
                                amount={<span className={tone}>{cash.signed(entry.worth, seed.income)}</span>}
                                day={entry.day}
                                key={entry.id}
                            >
                                {copy.drawer.logged}
                            </DateAmount>
                        ))}
                    </Section>
                )}
            </Sheet.Body>
            <Sheet.Footer className="border-t pt-3 pb-5">
                {logCharge ? (
                    <div className="flex flex-wrap gap-2">
                        <Button className="flex-1" onClick={() => onSkip(schedule)} variant="outline">
                            {schedule.due.length > 1
                                ? copy.log.skipAll({ count: String(schedule.due.length) })
                                : copy.log.skip}
                        </Button>
                        <Button className="flex-[2]" onClick={() => actions.log(schedule, logCharge)}>
                            <Glyph icon={Tick02Icon} size={15} />
                            {copy.actions.logIt}
                        </Button>
                    </div>
                ) : null}
                <div className="flex flex-wrap items-center justify-between gap-1">
                    {state === "stopped" ? null : (
                        <Button onClick={() => actions.edit(schedule)} size="sm" variant="outline">
                            <Glyph icon={PencilEdit01Icon} size={15} />
                            {copy.actions.edit}
                        </Button>
                    )}
                    {state === "active" ? (
                        <Button onClick={() => actions.pause(schedule)} size="sm" variant="ghost">
                            <Glyph icon={PauseIcon} size={15} />
                            {copy.actions.pause}
                        </Button>
                    ) : (
                        <Button
                            onClick={() => (state === "paused" ? actions.resume(schedule) : actions.restart(schedule))}
                            size="sm"
                            variant="ghost"
                        >
                            <Glyph icon={PlayIcon} size={15} />
                            {state === "paused" ? copy.actions.resume : copy.actions.restart}
                        </Button>
                    )}
                </div>
            </Sheet.Footer>
        </>
    );
}

export function SchedulePanel({
    actions,
    model,
    onClose,
    onSkip,
    onStep,
    position,
    returnFocus,
    schedule,
    step,
}: {
    actions: ScheduleActions;
    model: RecurringModel;
    onClose: () => void;
    onSkip: (schedule: Schedule) => void;
    onStep: ((by: 1 | -1) => void) | null;
    position: ReactNode;
    returnFocus: (item: string) => HTMLElement | null;
    schedule: Schedule | null;
    step?: "next" | "prev";
}) {
    const wide = useWide();
    const surface = useRef<HTMLDivElement>(null);
    // The sheet slides out after the schedule clears, and it should carry the schedule with it.
    const [shown, setShown] = useState(schedule);
    if (schedule && schedule !== shown) {
        setShown(schedule);
    }
    const more = shown ? <ScheduleMenu actions={actions} schedule={shown} withEntries /> : null;
    const { drawer } = useIntlayer("dashboard-recurring");
    return (
        <Sheet
            onOpenChange={(open) => (open ? undefined : onClose())}
            open={schedule !== null}
            side={wide ? "right" : "bottom"}
        >
            <SheetContent
                finalFocus={() => shown && returnFocus(shown.id)}
                showClose={false}
                showGrabber={false}
                size={wide ? "auto" : "full"}
            >
                <DockedKeys active={schedule !== null} onClose={onClose} onStep={onStep} surface={surface} />
                {shown ? (
                    <div className="flex min-h-0 w-full min-w-0 flex-1 flex-col" data-recurring-sheet ref={surface}>
                        <PanelBar
                            docked={false}
                            more={more}
                            onClose={onClose}
                            onStep={onStep}
                            position={position}
                            heading={drawer.details}
                            title={shown.name}
                        />
                        <Body actions={actions} model={model} onSkip={onSkip} schedule={shown} step={step} />
                    </div>
                ) : null}
            </SheetContent>
        </Sheet>
    );
}
