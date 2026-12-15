import ChevronDownIcon from "@hugeicons/core-free-icons/ChevronDownIcon";
import Tick02Icon from "@hugeicons/core-free-icons/Tick02Icon";
import { HugeiconsIcon } from "@hugeicons/react";
import { BUDGET_TYPE, periodEnd, startOfPeriod } from "@outlayr/money/budget-window";
import { addDays } from "@outlayr/money/calendar";
import { zoneOffsets } from "@outlayr/money/ledger-zone";
import { isoWeek, monthGrid, weekDays, weekdayOrder } from "@outlayr/money/time-grid";
import { zoneChoices, zoneCity } from "@outlayr/money/zone-choices";
import { LANGUAGES } from "@outlayr/shared/i18n";
import { useDbClient } from "@tanstack/react-db";
import { Button } from "panelui-web/button";
import { Command } from "panelui-web/command";
import { Select } from "panelui-web/select";
import { useContext, useId, useState, useSyncExternalStore } from "react";
import { useIntlayer, useLocale } from "react-intlayer";
import { SkeletonBox } from "skullet/react";

import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { SelectContent } from "@/components/ui/select-content";
import { LedgerSettingsContext, useDisplayFormat } from "@/lib/ledger-settings";
import { profileOf } from "@/lib/ledger-write";
import { useLedgerProfiles } from "@/lib/profile-registry";

import { currentMinute, subscribeMinute } from "./minute";
import { Choice, Row, SectionHead, SettingsCard, Tray, useSaveSettings } from "./parts";

const SUNDAY = 1;
const MONDAY = 2;
const LAST_MONTH_DAY = 28;
const MONTH_DAYS = Array.from({ length: LAST_MONTH_DAY }, (_, index) => String(index + 1));

function useRange(type: number) {
    const { firstDayOfMonth, firstWeekday } = useContext(LedgerSettingsContext);
    const { today } = useDashboard().ledger;
    const { locale } = useLocale();
    const { date } = LANGUAGES[locale];
    const start = startOfPeriod(new Date(`${today}T12:00:00`), type, { firstDayOfMonth, firstWeekday });
    const last = addDays(periodEnd(start, type), -1);
    // Node's ICU pads the dash with thin spaces where Chrome's uses plain ones, which fails hydration.
    return new Intl.DateTimeFormat(date === "en-GB" ? "en-US" : date, {
        day: "numeric",
        month: "short",
    })
        .formatRange(start, last)
        .replaceAll("\u2009", " ");
}

export function Time() {
    const copy = useIntlayer("dashboard-settings");
    const { firstDayOfMonth, firstWeekday, timeZone, use24HourClock } = useContext(LedgerSettingsContext);
    const save = useSaveSettings();
    const week = useRange(BUDGET_TYPE.week);
    const month = useRange(BUDGET_TYPE.month);
    const dayId = useId();
    const { time } = copy;
    const { clockTime } = useDisplayFormat();
    const clock = useSyncExternalStore<string | null>(subscribeMinute, nowClock, serverClock);
    const now = useSyncExternalStore(subscribeMinute, currentMinute, serverMinute);
    const activeProfile = profileOf(useDbClient());
    const profiles = useLedgerProfiles();
    const ownLedger = activeProfile === null || profiles.some((profile) => profile.id === activeProfile);
    const browserZone = useSyncExternalStore<string | null>(noSubscribe, browserTimeZone, serverZone);
    const { today } = useDashboard().ledger;
    return (
        <Tray>
            <SectionHead title={copy.sections.time} />
            <SettingsCard title={time.starts}>
                <Row hint={<span className="font-app-mono">{time.weekNote({ range: week })}</span>} label={time.week}>
                    <Choice
                        label={time.week.value}
                        onChange={(next) => save({ firstWeekday: String(next) })}
                        options={[
                            { label: time.sunday.value, value: SUNDAY },
                            { label: time.monday.value, value: MONDAY },
                        ]}
                        value={firstWeekday === MONDAY ? MONDAY : SUNDAY}
                    />
                </Row>
                <Row
                    hint={<span className="font-app-mono">{time.monthNote({ range: month })}</span>}
                    label={time.month}
                    labelFor={dayId}
                >
                    <Select
                        items={MONTH_DAYS.map((day) => ({ label: time.day({ day }).value, value: day }))}
                        onValueChange={(day) => day && save({ firstDayOfMonth: day })}
                        value={String(firstDayOfMonth)}
                    >
                        <Select.Trigger className="w-28" id={dayId}>
                            <Select.Value />
                        </Select.Trigger>
                        <SelectContent>
                            {MONTH_DAYS.map((day) => (
                                <Select.Item key={day} value={day}>
                                    {time.day({ day })}
                                </Select.Item>
                            ))}
                        </SelectContent>
                    </Select>
                </Row>
            </SettingsCard>
            <SettingsCard title={time.format}>
                <Row
                    hint={
                        clock === null ? (
                            <SkeletonBox className="inline-block h-3.5 w-36 align-middle" />
                        ) : (
                            <span className="font-app-mono">{time.now({ time: clockTime(clock) })}</span>
                        )
                    }
                    label={time.clock}
                >
                    <Choice
                        label={time.clock.value}
                        onChange={(next) => save({ use24HourClock: String(next === "24") })}
                        options={[
                            { label: time.twelveHour.value, value: "12" },
                            { label: time.twentyFourHour.value, value: "24" },
                        ]}
                        value={use24HourClock ? "24" : "12"}
                    />
                </Row>
            </SettingsCard>
            <SettingsCard title={time.timeZone}>
                <HomeZone
                    browserZone={browserZone}
                    disabled={!ownLedger}
                    home={timeZone}
                    now={now}
                    onPick={(zone) => save({ homeTimeZone: zone })}
                />
            </SettingsCard>
            <Calendar firstWeekday={firstWeekday === MONDAY ? MONDAY : SUNDAY} today={today} />
        </Tray>
    );
}

const noSubscribe = () => () => undefined;

// The list runs west to east, so the current zone can open far below the fold.
const revealCurrent = (list: HTMLDivElement | null) => {
    list?.querySelector("[aria-current='true']")?.scrollIntoView({ block: "center" });
};

const browserTimeZone = () => {
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    return zoneOffsets(zone) === null ? null : zone;
};

const serverZone = () => null;

const two = (value: number) => String(value).padStart(2, "0");

const localDay = (at: number) => {
    const date = new Date(at);
    return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
};

function HomeZone({
    browserZone,
    disabled,
    home,
    now,
    onPick,
}: {
    browserZone: string | null;
    disabled: boolean;
    home: string | null;
    now: number;
    onPick: (zone: string) => void;
}) {
    const { time } = useIntlayer("dashboard-settings");
    const { locale } = useLocale();
    const { date } = LANGUAGES[locale];
    const { clockTime } = useDisplayFormat();
    const [open, setOpen] = useState(false);
    const weekday = new Intl.DateTimeFormat(date, { timeZone: "UTC", weekday: "short" });
    const homeOffset = home === null ? null : zoneOffsets(home);
    const browserOffset = browserZone === null ? null : zoneOffsets(browserZone);
    const browserDiffers = homeOffset !== null && browserOffset !== null && homeOffset(now) !== browserOffset(now);
    const label =
        home === null ? (
            time.notSet
        ) : (
            <>
                {zoneCity(home)}, <span className="font-app-mono tabular-nums">{zoneLabel(home)}</span>
            </>
        );
    const browserDay = localDay(now);
    const all = open ? zoneChoices(now, [home, browserZone]) : [];
    const browserChoice = browserZone === null ? null : (all.find((choice) => choice.id === browserZone) ?? null);
    const choices = all.filter((choice) => choice.id !== browserZone);
    const row = (choice: { id: string; city: string; offsetMinutes: number }, browser: boolean) => {
        const selected = home === choice.id;
        const wall = new Date(now + choice.offsetMinutes * 60_000);
        const clock = clockTime(`${two(wall.getUTCHours())}:${two(wall.getUTCMinutes())}`);
        const day = wall.toISOString().slice(0, 10);
        const timeLabel = day === browserDay ? clock : `${weekday.format(wall)} ${clock}`;
        return (
            <Command.Item
                aria-current={selected}
                key={browser ? "browser" : choice.id}
                kind={
                    <span className="flex items-center gap-1.5">
                        <span className="font-app-mono tabular-nums">{timeLabel}</span>
                        <span className="flex size-3.5 items-center justify-center">
                            {selected ? <HugeiconsIcon className="text-app-tint" icon={Tick02Icon} size={14} /> : null}
                        </span>
                    </span>
                }
                onSelect={() => {
                    onPick(choice.id);
                    setOpen(false);
                }}
                textValue={
                    browser ? `${choice.city} ${choice.id} ${time.thisBrowser.value}` : `${choice.city} ${choice.id}`
                }
                value={browser ? `browser:${choice.id}` : choice.id}
            >
                <span className={selected ? "font-semibold" : undefined}>
                    {choice.city}
                    {browser ? (
                        <span className="text-app-muted">
                            {" · "}
                            {time.thisBrowser}
                        </span>
                    ) : null}
                </span>
            </Command.Item>
        );
    };
    return (
        <Row
            hint={
                <>
                    <span className="block">{time.homeZoneHint}</span>
                    {!disabled && browserDiffers && browserZone !== null ? (
                        <span className="block">
                            {time.browserZone({ city: zoneCity(browserZone) })}{" "}
                            <button
                                className="text-app-tint rounded-app-xs focus-visible:ring-ring font-medium outline-none hover:underline focus-visible:ring-2"
                                onClick={() => onPick(browserZone)}
                                type="button"
                            >
                                {time.useBrowserZone}
                            </button>
                        </span>
                    ) : null}
                </>
            }
            label={time.homeTimeZone}
        >
            <Popover onOpenChange={setOpen} open={open}>
                <PopoverTrigger
                    disabled={disabled}
                    render={<Button className="gap-1.5" disabled={disabled} size="sm" variant="outline" />}
                >
                    <span>{label}</span>
                    <HugeiconsIcon className="text-app-muted" icon={ChevronDownIcon} size={14} />
                </PopoverTrigger>
                <PopoverContent align="end" className="w-80 p-2.5" sideOffset={4}>
                    <Command
                        className="-mx-2 w-auto border-0 bg-transparent shadow-none"
                        label={time.homeTimeZone.value}
                        variant="compact"
                    >
                        <Command.Input autoFocus className="max-sm:text-base" placeholder={time.searchZone.value} />
                        <Command.List className="max-h-80 flex-none overflow-y-auto" ref={revealCurrent}>
                            <Command.Empty>{time.zoneNone}</Command.Empty>
                            {browserChoice ? (
                                <>
                                    {row(browserChoice, true)}
                                    <Command.Separator />
                                </>
                            ) : null}
                            {choices.map((choice) => row(choice, false))}
                        </Command.List>
                    </Command>
                </PopoverContent>
            </Popover>
        </Row>
    );
}

const nowClock = () => {
    const now = new Date();
    return `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
};

const serverClock = () => null;
const serverMinute = () => 0;

function zoneLabel(timeZone: string) {
    try {
        return (
            new Intl.DateTimeFormat("en-US", { timeZone, timeZoneName: "longOffset" })
                .formatToParts(new Date())
                .find((part) => part.type === "timeZoneName")
                ?.value.replace("GMT", "UTC") ?? ""
        );
    } catch {
        return "";
    }
}

// PanelUI has no month calendar: day-grid draws dots sized by activity, not dated cells.
function Calendar({ firstWeekday, today }: { firstWeekday: number; today: string }) {
    const { time } = useIntlayer("dashboard-settings");
    const { locale } = useLocale();
    const { date } = LANGUAGES[locale];
    const week = new Set(weekDays(today, firstWeekday));
    const title = new Intl.DateTimeFormat(date, { month: "long", timeZone: "UTC", year: "numeric" }).format(
        new Date(`${today}T12:00:00Z`)
    );
    const weekday = new Intl.DateTimeFormat(date, { timeZone: "UTC", weekday: "narrow" });
    return (
        <SettingsCard
            action={
                <span className="text-app-muted text-app-label font-mono">
                    {time.weekNumber({ week: isoWeek(today) })}
                </span>
            }
            title={<span className="capitalize">{title}</span>}
        >
            <div className="text-app-label grid grid-cols-7 gap-1 pt-1 text-center font-mono">
                {weekdayOrder(firstWeekday).map((day) => (
                    <span
                        className="text-app-muted text-app-caption flex h-8 items-center justify-center font-sans"
                        key={day}
                    >
                        {weekday.format(new Date(`${day}T12:00:00Z`))}
                    </span>
                ))}
                {monthGrid(today, firstWeekday).map((cell, index) => {
                    if (cell === null) {
                        return <span aria-hidden key={`blank-${index}`} />;
                    }
                    const isToday = cell.day === today;
                    const inWeek = week.has(cell.day);
                    const weekTint = inWeek ? "bg-app-tint/15" : "";
                    return (
                        <span
                            aria-current={isToday ? "date" : undefined}
                            className={`rounded-app-sm flex h-9 items-center justify-center ${
                                isToday ? "bg-app-tint text-app-on-tint" : weekTint
                            } ${cell.inMonth || inWeek ? "" : "text-app-muted"}`}
                            key={cell.day}
                        >
                            {Number(cell.day.slice(8))}
                        </span>
                    );
                })}
            </div>
        </SettingsCard>
    );
}
