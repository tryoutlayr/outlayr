"use client";

import { ACCENT_PALETTE } from "@outlayr/money/accent";
import { chooseTheme, readTheme, subscribeTheme, THEMES } from "@outlayr/shared/theme";
import { useContext, useSyncExternalStore } from "react";
import { useIntlayer } from "react-intlayer";
import { SkeletonBox } from "skullet/react";

import { Switch } from "@/components/ui/switch";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { LedgerSettingsContext, useDisplayFormat } from "@/lib/ledger-settings";

import { instantStatusText, useInstantSetting } from "./instant-save";
import { subscribeMinute } from "./minute";
import { SettingRow, Swatches } from "./parts";

const serverClock = () => null;

const nowClock = () => {
    const now = new Date();
    return `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
};

export function ThemeRow() {
    const copy = useIntlayer("dashboard-settings").appearance;
    const theme = useSyncExternalStore(subscribeTheme, readTheme, () => "system" as const);
    return (
        <SettingRow field="preferences.theme" hint={copy.themeHint} label={copy.theme}>
            <ToggleGroup
                variant="segmented"
                aria-label={copy.theme.value}
                data-setting-control=""
                onValueChange={(next) => {
                    const picked = THEMES.find((value) => value === next[0]);
                    if (picked) {
                        chooseTheme(picked);
                    }
                }}
                value={[theme]}
            >
                {THEMES.map((value) => (
                    <ToggleGroupItem key={value} value={value}>
                        {copy[value]}
                    </ToggleGroupItem>
                ))}
            </ToggleGroup>
        </SettingRow>
    );
}

export function AccentRow() {
    const full = useIntlayer("dashboard-settings");
    const copy = full.appearance;
    const { accent } = useContext(LedgerSettingsContext);
    const instant = useInstantSetting("accentColor", String(accent.value));
    const picked = ACCENT_PALETTE.find((option) => String(option.value) === instant.value) ?? accent;
    return (
        <SettingRow
            field="preferences.accent"
            hint={copy.accents[picked.key]}
            label={copy.accent}
            restoring={instant.restoring}
            status={instantStatusText(instant.status, full.frame.saving.value, full.frame.saved.value)}
        >
            <div data-setting-control="">
                <Swatches
                    className="flex w-fit shrink-0 gap-2"
                    label={copy.accent.value}
                    onChange={(next) => {
                        const option = ACCENT_PALETTE.find((each) => each.key === next);
                        if (option) {
                            instant.set(String(option.value));
                        }
                    }}
                    options={ACCENT_PALETTE.map((option) => ({
                        color: `light-dark(${option.light}, ${option.dark})`,
                        label: copy.accents[option.key].value,
                        value: option.key,
                    }))}
                    value={picked.key}
                />
            </div>
        </SettingRow>
    );
}

export function ShowCentsRow() {
    const full = useIntlayer("dashboard-settings");
    const { showCents } = useContext(LedgerSettingsContext);
    const instant = useInstantSetting("showCents", String(showCents));
    return (
        <SettingRow
            field="preferences.showCents"
            label={full.money.showCents}
            restoring={instant.restoring}
            status={instantStatusText(instant.status, full.frame.saving.value, full.frame.saved.value)}
        >
            <Switch
                aria-label={full.money.showCents.value}
                checked={instant.value === "true"}
                data-setting-control=""
                onCheckedChange={(next) => instant.set(String(next))}
            />
        </SettingRow>
    );
}

export function IncomeTrackingRow() {
    const full = useIntlayer("dashboard-settings");
    const { incomeTracking } = useContext(LedgerSettingsContext);
    const instant = useInstantSetting("incomeTracking", String(incomeTracking));
    return (
        <SettingRow
            field="preferences.incomeTracking"
            label={full.money.incomeTracking}
            restoring={instant.restoring}
            status={instantStatusText(instant.status, full.frame.saving.value, full.frame.saved.value)}
        >
            <Switch
                aria-label={full.money.incomeTracking.value}
                checked={instant.value === "true"}
                data-setting-control=""
                onCheckedChange={(next) => instant.set(String(next))}
            />
        </SettingRow>
    );
}

export function InstallmentsByMonthRow() {
    const full = useIntlayer("dashboard-settings");
    const { installmentsByMonth } = useContext(LedgerSettingsContext);
    const instant = useInstantSetting("installmentsByMonth", String(installmentsByMonth));
    return (
        <SettingRow
            field="preferences.installmentsByMonth"
            hint={full.money.installmentsByMonthHint}
            label={full.money.installmentsByMonth}
            restoring={instant.restoring}
            status={instantStatusText(instant.status, full.frame.saving.value, full.frame.saved.value)}
        >
            <Switch
                aria-label={full.money.installmentsByMonth.value}
                checked={instant.value === "true"}
                data-setting-control=""
                onCheckedChange={(next) => instant.set(String(next))}
            />
        </SettingRow>
    );
}

export function AnimatedChartsRow() {
    const full = useIntlayer("dashboard-settings");
    const { animatedCharts } = useContext(LedgerSettingsContext);
    const instant = useInstantSetting("animatedCharts", String(animatedCharts));
    return (
        <SettingRow
            field="preferences.animatedCharts"
            label={full.appearance.animatedCharts}
            restoring={instant.restoring}
            status={instantStatusText(instant.status, full.frame.saving.value, full.frame.saved.value)}
        >
            <Switch
                aria-label={full.appearance.animatedCharts.value}
                checked={instant.value === "true"}
                data-setting-control=""
                onCheckedChange={(next) => instant.set(String(next))}
            />
        </SettingRow>
    );
}

export function ClockRow() {
    const full = useIntlayer("dashboard-settings");
    const { time } = full;
    const { use24HourClock } = useContext(LedgerSettingsContext);
    const { clockTime } = useDisplayFormat();
    const clock = useSyncExternalStore<string | null>(subscribeMinute, nowClock, serverClock);
    const instant = useInstantSetting("use24HourClock", String(use24HourClock));
    const selected = instant.value === "true" ? "24" : "12";
    const hint =
        clock === null ? (
            <SkeletonBox className="inline-block h-3.5 w-36 align-middle" />
        ) : (
            <span>{time.now({ time: clockTime(clock) })}</span>
        );
    return (
        <SettingRow
            field="time.clock"
            hint={hint}
            label={time.clock}
            restoring={instant.restoring}
            status={instantStatusText(instant.status, full.frame.saving.value, full.frame.saved.value)}
        >
            <ToggleGroup
                variant="segmented"
                aria-label={time.clock.value}
                data-setting-control=""
                onValueChange={(next) => {
                    const [picked] = next;
                    if (picked === "12" || picked === "24") {
                        instant.set(String(picked === "24"));
                    }
                }}
                value={[selected]}
            >
                <ToggleGroupItem value="12">{time.twelveHour}</ToggleGroupItem>
                <ToggleGroupItem value="24">{time.twentyFourHour}</ToggleGroupItem>
            </ToggleGroup>
        </SettingRow>
    );
}
