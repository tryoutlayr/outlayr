import AlertCircleIcon from "@hugeicons/core-free-icons/AlertCircleIcon";
import ChevronDownIcon from "@hugeicons/core-free-icons/ChevronDownIcon";
import Search01Icon from "@hugeicons/core-free-icons/Search01Icon";
import Tick02Icon from "@hugeicons/core-free-icons/Tick02Icon";
import { HugeiconsIcon } from "@hugeicons/react";
import { BUDGET_TYPE, periodEnd, startOfPeriod } from "@outlayr/money/budget-window";
import { addDays } from "@outlayr/money/calendar";
import { zoneOffsets } from "@outlayr/money/ledger-zone";
import { isoWeek, monthGrid, weekDays, weekdayOrder } from "@outlayr/money/time-grid";
import { zoneChoices, zoneCity } from "@outlayr/money/zone-choices";
import { LANGUAGES } from "@outlayr/shared/i18n";
import { useDbClient } from "@tanstack/react-db";
import { useQuery } from "@tanstack/react-query";
import { useContext, useId, useState, useSyncExternalStore } from "react";
import type { ReactNode } from "react";
import { useIntlayer, useLocale } from "react-intlayer";
import { Skeleton } from "skullet/react";

import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogClose, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { flowMotion, flowMotionFrom } from "@/components/ui/flow-motion";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { LoadError, useKeptFailure } from "@/components/ui/load-error";
import { SegmentedControl, SegmentedControlItem } from "@/components/ui/segmented-control";
import { Select, SelectContent, SelectIcon, SelectItem, SelectTrigger } from "@/components/ui/select";
import { LedgerSettingsContext } from "@/lib/ledger-settings";
import { profileOf } from "@/lib/ledger-write";
import { profilesOf, profilesQuery } from "@/lib/profile-registry";
import { cn } from "@/lib/utils";

import { SettingsDialogContent } from "./dialog-content";
import { SettingsDialogFooter } from "./dialog-footer";
import { instantStatusText, useInstantSetting } from "./instant-save";
import { currentMinute, serverMinute, subscribeMinute } from "./minute";
import { SectionHead, SettingRow, SettingsSection } from "./parts";
import { ClockRow } from "./quick-controls";
import { SETTING_FIELD_IDS } from "./registry";

const SUNDAY = 1;
const MONDAY = 2;
const LAST_MONTH_DAY = 28;
const MONTH_DAYS = Array.from({ length: LAST_MONTH_DAY }, (_, index) => String(index + 1));
const PAGE = "flex min-w-0 flex-col gap-6 pb-8 max-sm:gap-5";
const SELECTED =
    "bg-[color-mix(in_oklab,var(--color-app-ink)_11%,var(--color-app-float))] shadow-(--shadow-app-segment)";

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
    const { firstDayOfMonth, firstWeekday, timeZone } = useContext(LedgerSettingsContext);
    const week = useRange(BUDGET_TYPE.week);
    const month = useRange(BUDGET_TYPE.month);
    const dayId = useId();
    const { time, frame } = copy;
    const now = useSyncExternalStore(subscribeMinute, currentMinute, serverMinute);
    const activeProfile = profileOf(useDbClient());
    const profiles = useQuery(profilesQuery);
    const list = profilesOf(profiles.data);
    const ownLedger = activeProfile === null || list.some((profile) => profile.id === activeProfile);
    const ownershipPending = activeProfile !== null && profiles.isPending;
    const ownershipFailure = useKeptFailure(profiles.error, profiles.isPending);
    const ownershipError =
        activeProfile !== null && ownershipFailure.error !== null && profiles.data === undefined
            ? ownershipFailure.error
            : null;
    const browserZone = useSyncExternalStore<string | null>(noSubscribe, browserTimeZone, serverZone);
    const { today } = useDashboard().ledger;
    const weekInstant = useInstantSetting("firstWeekday", String(firstWeekday === MONDAY ? MONDAY : SUNDAY));
    const weekday = Number(weekInstant.value) === MONDAY ? MONDAY : SUNDAY;
    const monthInstant = useInstantSetting("firstDayOfMonth", String(firstDayOfMonth));
    const day = Number(monthInstant.value) > 0 ? Number(monthInstant.value) : firstDayOfMonth;
    return (
        <div className={PAGE} ref={flowMotion}>
            <SectionHead title={copy.sections.time} />
            <SettingsSection title={time.starts}>
                <SettingRow
                    field={SETTING_FIELD_IDS.timeWeek}
                    hint={time.weekNote({ range: week })}
                    label={time.week}
                    restoring={weekInstant.restoring}
                    status={instantStatusText(weekInstant.status, frame.saving.value, frame.saved.value)}
                >
                    <SegmentedControl
                        aria-label={time.week.value}
                        className="w-[220px] max-w-full"
                        data-setting-control=""
                        onValueChange={(picked) => {
                            if (picked === String(SUNDAY) || picked === String(MONDAY)) {
                                weekInstant.set(picked);
                            }
                        }}
                        value={String(weekday)}
                    >
                        <SegmentedControlItem value={String(SUNDAY)}>{time.sunday}</SegmentedControlItem>
                        <SegmentedControlItem value={String(MONDAY)}>{time.monday}</SegmentedControlItem>
                    </SegmentedControl>
                </SettingRow>
                <SettingRow
                    field={SETTING_FIELD_IDS.timeMonth}
                    hint={time.monthNote({ range: month })}
                    label={time.month}
                    labelFor={dayId}
                    restoring={monthInstant.restoring}
                    status={instantStatusText(monthInstant.status, frame.saving.value, frame.saved.value)}
                >
                    <div className="max-w-full min-w-0" data-setting-control="">
                        <Select
                            variant="spacious"
                            onValueChange={(next) => {
                                if (next !== null) {
                                    monthInstant.set(next);
                                }
                            }}
                            value={String(day)}
                        >
                            <SelectTrigger className="w-32 min-w-28" id={dayId}>
                                <span className="min-w-0 flex-1">{time.day({ day: String(day) })}</span>
                                <SelectIcon />
                            </SelectTrigger>
                            <SelectContent align="end">
                                {MONTH_DAYS.map((value) => (
                                    <SelectItem key={value} label={time.day({ day: value }).value} value={value}>
                                        {time.day({ day: value })}
                                    </SelectItem>
                                ))}
                            </SelectContent>
                        </Select>
                    </div>
                </SettingRow>
            </SettingsSection>
            <SettingsSection title={time.format}>
                <ClockRow />
            </SettingsSection>
            <SettingsSection title={time.timeZone}>
                {ownershipError === null ? (
                    <Skeleton loading={ownershipPending}>
                        <HomeZone browserZone={browserZone} disabled={!ownLedger} home={timeZone} now={now} />
                    </Skeleton>
                ) : (
                    <LoadError
                        error={ownershipError}
                        kind="panel"
                        onRetry={() => profiles.refetch()}
                        retrying={ownershipFailure.retrying}
                        title={time.loadFailed}
                    />
                )}
            </SettingsSection>
            <Calendar firstWeekday={weekday} today={today} />
        </div>
    );
}

const noSubscribe = () => () => undefined;

const revealCurrent = (list: HTMLDivElement | null) => {
    list?.querySelector("[data-current='true']")?.scrollIntoView({ block: "center" });
};

const browserTimeZone = () => {
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    return zoneOffsets(zone) === null ? null : zone;
};

const serverZone = () => null;

const two = (value: number) => String(value).padStart(2, "0");

const offsetText = (minutes: number) => {
    const sign = minutes < 0 ? "-" : "+";
    const absolute = Math.abs(minutes);
    return `UTC${sign}${two(Math.floor(absolute / 60))}:${two(absolute % 60)}`;
};

const fold = (value: string) =>
    value
        .normalize("NFD")
        .replaceAll(/[\u0300-\u036F]/gu, "")
        .toLocaleLowerCase();

function HomeZone({
    browserZone,
    disabled,
    home,
    now,
}: {
    browserZone: string | null;
    disabled: boolean;
    home: string | null;
    now: number;
}) {
    const full = useIntlayer("dashboard-settings");
    const { time, account, frame } = full;
    const instant = useInstantSetting("homeTimeZone", home ?? "");
    const current = instant.value === "" ? null : instant.value;
    const [open, setOpen] = useState(false);
    const [query, setQuery] = useState("");
    const homeOffset = current === null ? null : zoneOffsets(current);
    const browserOffset = browserZone === null ? null : zoneOffsets(browserZone);
    const browserDiffers =
        homeOffset !== null && browserOffset !== null && current !== null && browserZone !== null
            ? homeOffset(now) !== browserOffset(now)
            : false;
    let hint: ReactNode;
    if (disabled) {
        hint = time.sharedProfileHint;
    } else if (current === null) {
        hint = browserZone === null ? undefined : time.timeZoneHint;
    } else {
        hint = time.homeZoneHint;
    }
    let shown: ReactNode;
    if (current === null) {
        shown = browserZone === null ? time.notSet : time.thisDevice;
    } else {
        shown = (
            <>
                {zoneCity(current)}, <span className="tabular-nums">{zoneLabel(current)}</span>
            </>
        );
    }
    const choices = zoneChoices(now, [current, browserZone]);
    const needle = fold(query.trim());
    const visible =
        needle === ""
            ? choices
            : choices.filter((choice) => {
                  const text = `${choice.city} ${choice.id} ${offsetText(choice.offsetMinutes)}`;
                  return fold(text).includes(needle);
              });
    const close = () => {
        setOpen(false);
        setQuery("");
    };
    const pick = (zone: string) => {
        instant.set(zone);
        close();
    };
    return (
        <>
            <SettingRow
                field={SETTING_FIELD_IDS.timeHomeTimeZone}
                hint={hint}
                label={time.homeTimeZone}
                restoring={instant.restoring}
                status={instantStatusText(instant.status, frame.saving.value, frame.saved.value)}
            >
                {disabled ? (
                    <span className="text-app-body text-app-ink">
                        {current === null ? time.notSet : zoneCity(current)}
                    </span>
                ) : (
                    <Button
                        className="h-auto min-h-7 max-w-full gap-1.5 py-1 whitespace-normal"
                        data-setting-control=""
                        onClick={() => setOpen(true)}
                        size="sm"
                        variant="outline"
                    >
                        <span className="min-w-0 wrap-anywhere">{shown}</span>
                        <HugeiconsIcon className="text-app-muted shrink-0" icon={ChevronDownIcon} size={14} />
                    </Button>
                )}
            </SettingRow>
            {!disabled && browserDiffers && browserZone !== null ? (
                <SettingRow label={time.browserZone({ city: zoneCity(browserZone) })}>
                    <Button
                        data-setting-control=""
                        onClick={() => instant.set(browserZone)}
                        size="sm"
                        variant="outline"
                    >
                        {time.useBrowserZone}
                    </Button>
                </SettingRow>
            ) : null}
            <Dialog
                onOpenChange={(next) => {
                    if (next) {
                        setOpen(true);
                    } else {
                        close();
                    }
                }}
                open={open}
            >
                <SettingsDialogContent className="sm:max-w-md">
                    <DialogHeader>
                        <DialogTitle>{time.homeTimeZone}</DialogTitle>
                    </DialogHeader>
                    <DialogBody>
                        <InputGroup variant="spaced" className="h-10">
                            <InputGroupAddon>
                                <HugeiconsIcon icon={Search01Icon} size={16} />
                            </InputGroupAddon>
                            <InputGroupInput
                                aria-label={time.searchZone.value}
                                autoFocus
                                className="max-sm:text-base"
                                onChange={(event) => setQuery(event.target.value)}
                                placeholder={time.searchZone.value}
                                value={query}
                            />
                        </InputGroup>
                        {visible.length === 0 ? (
                            <div className="flex items-center gap-2 py-2">
                                <HugeiconsIcon className="text-app-warn shrink-0" icon={AlertCircleIcon} size={16} />
                                <span className="text-app-body min-w-0 flex-1 wrap-anywhere">{time.zoneNone}</span>
                                <Button onClick={() => setQuery("")} size="sm" variant="outline">
                                    {frame.clearHint}
                                </Button>
                            </div>
                        ) : (
                            <div
                                className="flex max-h-72 flex-col overflow-y-auto"
                                ref={query.trim() === "" ? revealCurrent : undefined}
                            >
                                {visible.map((choice) => {
                                    const selected = current === choice.id;
                                    return (
                                        <button
                                            aria-current={selected ? "true" : undefined}
                                            className={cn(
                                                "hover:bg-app-hover focus-visible:bg-app-hover focus-visible:ring-app-tint/25 rounded-app-sm flex min-h-11 w-full items-center gap-3 px-2 py-2 text-left outline-none focus-visible:ring-2",
                                                selected && SELECTED
                                            )}
                                            data-current={selected ? "true" : undefined}
                                            key={choice.id}
                                            onClick={() => pick(choice.id)}
                                            type="button"
                                        >
                                            <span className="flex min-w-0 flex-1 flex-col">
                                                <span className="text-app-body text-app-ink font-medium wrap-anywhere">
                                                    {choice.city}
                                                    {choice.id === browserZone ? (
                                                        <span className="text-app-muted font-normal">
                                                            {" · "}
                                                            {time.thisBrowser}
                                                        </span>
                                                    ) : null}
                                                </span>
                                                <span className="text-app-muted text-app-label tabular-nums">
                                                    {offsetText(choice.offsetMinutes)}
                                                </span>
                                            </span>
                                            {selected ? (
                                                <HugeiconsIcon
                                                    className="text-app-ink shrink-0"
                                                    icon={Tick02Icon}
                                                    size={16}
                                                />
                                            ) : null}
                                        </button>
                                    );
                                })}
                            </div>
                        )}
                    </DialogBody>
                    <SettingsDialogFooter>
                        <DialogClose render={<Button className="h-app-control!" variant="ghost" />}>
                            {account.cancel}
                        </DialogClose>
                    </SettingsDialogFooter>
                </SettingsDialogContent>
            </Dialog>
        </>
    );
}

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

const gridMotion = flowMotionFrom("week-grid");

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
        <SettingsSection
            action={
                <span className="text-app-muted text-app-label tabular-nums">
                    {time.weekNumber({ week: isoWeek(today) })}
                </span>
            }
            title={<span className="capitalize">{title}</span>}
        >
            <div className="text-app-label grid grid-cols-7 pt-2 text-center" key={firstWeekday} ref={gridMotion}>
                {weekdayOrder(firstWeekday).map((day) => (
                    <span className="text-app-muted text-app-caption flex h-8 items-center justify-center" key={day}>
                        {weekday.format(new Date(`${day}T12:00:00Z`))}
                    </span>
                ))}
                {monthGrid(today, firstWeekday).map((cell, index) => {
                    if (cell === null) {
                        return <span aria-hidden key={`blank-${index}`} />;
                    }
                    const isToday = cell.day === today;
                    const inWeek = week.has(cell.day);
                    return (
                        <span
                            aria-current={isToday ? "date" : undefined}
                            className={cn(
                                "flex h-9 items-center justify-center",
                                inWeek && "bg-app-fill",
                                isToday && "text-app-ink font-semibold",
                                !cell.inMonth && !inWeek && "text-app-muted"
                            )}
                            key={cell.day}
                        >
                            {Number(cell.day.slice(8))}
                        </span>
                    );
                })}
            </div>
        </SettingsSection>
    );
}
