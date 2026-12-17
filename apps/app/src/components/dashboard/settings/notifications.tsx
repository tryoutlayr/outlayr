import AlertCircleIcon from "@hugeicons/core-free-icons/AlertCircleIcon";
import Notification03Icon from "@hugeicons/core-free-icons/Notification03Icon";
import { HugeiconsIcon } from "@hugeicons/react";
import { api } from "@outlayr/backend/convex/_generated/api";
import { useOnChange, useTimers } from "@outlayr/shared/lifecycle";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useId, useReducer, useRef, useState, useSyncExternalStore } from "react";
import type { ReactNode } from "react";
import { useIntlayer, useLocale } from "react-intlayer";
import { Skeleton } from "skullet/react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { LoadError, useKeptFailure } from "@/components/ui/load-error";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Switch } from "@/components/ui/switch";
import { TimeField } from "@/components/ui/time-field";
import { pushConfigQuery, pushEndpointQuery, reminderQuery } from "@/lib/account-state";
import { convexClient } from "@/lib/convex";
import { clockOf } from "@/lib/ledger";
import { useDisplayFormat } from "@/lib/ledger-settings";
import { currentPush, pushAccess, subscribePush } from "@/lib/web-push";
import type { PushAccess } from "@/lib/web-push";

import { instantStatusText } from "./instant-save";
import type { InstantSaveStatus } from "./instant-save";
import { SectionHead, SettingRow, SettingsSection } from "./parts";
import { SETTING_FIELD_IDS } from "./registry";

const MORNING = 480;
const EVENING = 1200;
const DEFAULT_CUSTOM = 1290;
const PAGE = "flex min-w-0 flex-col gap-6 pb-8 max-sm:gap-5";
const noSubscribe = () => () => undefined;

// The compiler bails on `?.` and `??` inside try, so the key defaults live here.
const pushKeys = (keys: PushSubscriptionJSON["keys"]) => ({ auth: keys?.auth ?? "", p256dh: keys?.p256dh ?? "" });

/** A foreign endpoint is replaced rather than reused; without a key there is nothing to subscribe to. */
async function renewPush(held: PushSubscription | null, publicKey: string | null | undefined) {
    if (!publicKey) {
        return null;
    }
    if (held !== null) {
        await held.unsubscribe();
    }
    return subscribePush(publicKey);
}

type Slot = "custom" | "evening" | "morning";

const slotOf = (minute: number): Slot => {
    if (minute === MORNING) {
        return "morning";
    }
    return minute === EVENING ? "evening" : "custom";
};

function useReminderControl({
    endpoint,
    foreign,
    locale,
    publicKey,
    saved,
    onReread,
}: {
    endpoint: string | null;
    foreign: boolean;
    locale: string;
    onReread: () => void;
    publicKey: string | null | undefined;
    saved: number | false;
}) {
    const { frame } = useIntlayer("dashboard-settings");
    const queryClient = useQueryClient();
    const timers = useTimers();
    const [override, setOverride] = useState<number | false | null>(null);
    const [customSlot, setCustomSlot] = useState(false);
    const [status, setStatus] = useState<InstantSaveStatus>("idle");
    const seq = useRef(0);
    const generation = useRef(0);

    useOnChange([endpoint, foreign, saved, publicKey, locale], () => {
        generation.current += 1;
        return undefined;
    });

    const shown = override === null ? saved : override;
    const on = shown !== false;
    const slot: Slot = customSlot ? "custom" : slotOf(shown === false ? MORNING : shown);

    const notifyFailure = (retry: () => void) => {
        toast.error(frame.saveFailedRestored.value, {
            action: {
                label: frame.retry.value,
                onClick: retry,
            },
            duration: 10_000,
        });
    };
    const restore = (previous: number | false, previousCustom: boolean) => {
        setOverride(previous);
        setCustomSlot(previousCustom);
        setStatus("restored");
        timers.after(240, () => {
            setOverride((current) => (current === previous ? null : current));
            setStatus((current) => (current === "restored" ? "idle" : current));
        });
    };
    const markSaved = () => {
        setStatus("saved");
        timers.after(2000, () => setStatus((current) => (current === "saved" ? "idle" : current)));
    };

    const save = (nextMinute: number) => {
        const previousMinute = saved;
        const previousCustom = customSlot;
        seq.current += 1;
        const my = seq.current;
        const gen = generation.current;
        setOverride(nextMinute);
        setStatus("saving");
        const retry = () => {
            if (generation.current === gen) {
                save(nextMinute);
            }
        };
        const work = async () => {
            try {
                const held = await currentPush();
                let subscription = held;
                if (foreign) {
                    subscription = null;
                }
                if (subscription === null) {
                    subscription = await renewPush(held, publicKey);
                }
                onReread();
                if (seq.current !== my) {
                    return;
                }
                if (subscription === null) {
                    restore(previousMinute, previousCustom);
                    return;
                }
                const keys = pushKeys(subscription.toJSON().keys);
                const { timeZone } = Intl.DateTimeFormat().resolvedOptions();
                await convexClient().mutation(api.webPush.save, {
                    auth: keys.auth,
                    dailyMinute: nextMinute,
                    endpoint: subscription.endpoint,
                    locale: String(locale),
                    p256dh: keys.p256dh,
                    timeZone,
                });
                if (seq.current !== my) {
                    return;
                }
                queryClient.setQueryData(pushEndpointQuery.queryKey, { endpoint: subscription.endpoint });
                queryClient.setQueryData(reminderQuery(subscription.endpoint).queryKey, { dailyMinute: nextMinute });
                markSaved();
            } catch {
                if (seq.current !== my) {
                    return;
                }
                restore(previousMinute, previousCustom);
                notifyFailure(retry);
            }
        };
        void work();
    };

    const turnOff = () => {
        const previousMinute = saved;
        const previousCustom = customSlot;
        seq.current += 1;
        const my = seq.current;
        const gen = generation.current;
        const targetEndpoint = endpoint;
        setOverride(false);
        setStatus("saving");
        const retry = () => {
            if (generation.current === gen) {
                turnOff();
            }
        };
        const work = async () => {
            try {
                if (targetEndpoint !== null) {
                    await convexClient().mutation(api.webPush.remove, { endpoint: targetEndpoint });
                }
                if (seq.current !== my) {
                    return;
                }
                if (targetEndpoint !== null) {
                    queryClient.setQueryData(reminderQuery(targetEndpoint).queryKey, null);
                    queryClient.setQueryData(pushEndpointQuery.queryKey, { endpoint: null });
                }
                setOverride(false);
                setCustomSlot(false);
                markSaved();
            } catch {
                if (seq.current !== my) {
                    return;
                }
                restore(previousMinute, previousCustom);
                notifyFailure(retry);
            }
        };
        void work();
    };

    const change = (next: boolean) => {
        if (next) {
            const nextMinute = shown === false ? MORNING : shown;
            setCustomSlot(false);
            save(nextMinute);
        } else {
            turnOff();
        }
    };
    const pick = (next: Slot) => {
        const presets = { custom: DEFAULT_CUSTOM, evening: EVENING, morning: MORNING };
        setCustomSlot(next === "custom");
        save(presets[next]);
    };
    const pickCustom = (next: number) => {
        setCustomSlot(true);
        save(next);
    };
    return { change, on, pick, pickCustom, shown, slot, status };
}

function BrowserStatus({
    access,
    noKey,
    onCheckAgain,
}: {
    access: PushAccess | null;
    noKey: boolean;
    onCheckAgain: () => void;
}) {
    const copy = useIntlayer("dashboard-notifications");
    if (access === "unsupported" || noKey) {
        return (
            <SettingRow
                field={SETTING_FIELD_IDS.notificationsBrowser}
                hint={access === "unsupported" ? copy.unsupportedHint : copy.noPushKeyHint}
                label={copy.reminders}
            >
                <Switch aria-label={copy.reminders.value} checked={false} disabled />
            </SettingRow>
        );
    }
    if (access === "allowed") {
        return (
            <SettingRow field={SETTING_FIELD_IDS.notificationsBrowser} hint={copy.unsupportedBody} label={copy.allowed}>
                <HugeiconsIcon aria-hidden className="text-app-muted size-4 shrink-0" icon={Notification03Icon} />
            </SettingRow>
        );
    }
    const blocked = access === "blocked";
    return (
        <SettingRow
            field={SETTING_FIELD_IDS.notificationsBrowser}
            hint={blocked ? copy.offBody : undefined}
            label={
                <span className="flex items-center gap-2">
                    <HugeiconsIcon aria-hidden className="text-app-warn size-4 shrink-0" icon={AlertCircleIcon} />
                    <span>{blocked ? copy.notAllowed : copy.offTitle}</span>
                </span>
            }
        >
            <Button data-setting-control="" onClick={onCheckAgain} size="sm" variant="outline">
                {copy.checkAgain}
            </Button>
        </SettingRow>
    );
}

function ReminderChoice({
    children,
    field,
    hint,
    label,
    labelValue,
    value,
}: {
    children?: ReactNode;
    field: string;
    hint: ReactNode;
    label: ReactNode;
    labelValue: string;
    value: Slot;
}) {
    const id = useId();
    return (
        <SettingRow
            field={field}
            hint={hint}
            label={label}
            labelFor={id}
            leading={<RadioGroupItem aria-label={labelValue} id={id} value={value} />}
        >
            {children}
        </SettingRow>
    );
}

function ReminderBody({
    available,
    loadingReminder,
    onChange,
    onCustom,
    onPick,
    on,
    shown,
    slot,
    status,
}: {
    available: boolean;
    loadingReminder: boolean;
    onChange: (next: boolean) => void;
    onCustom: (next: number) => void;
    onPick: (next: Slot) => void;
    on: boolean;
    shown: number | false;
    slot: Slot;
    status: InstantSaveStatus;
}) {
    const copy = useIntlayer("dashboard-notifications");
    const full = useIntlayer("dashboard-settings");
    const { clockTime } = useDisplayFormat();
    const customId = useId();
    const time = (at: number) => clockTime(clockOf(at));
    const active = on && available;
    return (
        <>
            <SettingRow
                field={SETTING_FIELD_IDS.notificationsDaily}
                hint={active ? copy.remindHint : undefined}
                label={copy.remind}
                restoring={status === "restored"}
                status={instantStatusText(status, full.frame.saving.value, full.frame.saved.value)}
            >
                <Switch
                    aria-label={copy.remind.value}
                    checked={active}
                    data-setting-control=""
                    disabled={!available || loadingReminder}
                    onCheckedChange={onChange}
                    pending={status === "saving"}
                />
            </SettingRow>
            {active ? (
                <RadioGroup
                    aria-label={copy.daily.value}
                    className="gap-0"
                    onValueChange={(next) => {
                        if (next === "morning" || next === "evening" || next === "custom") {
                            onPick(next);
                        }
                    }}
                    value={slot}
                >
                    <ReminderChoice
                        field={SETTING_FIELD_IDS.notificationsMorning}
                        hint={copy.morningHint}
                        label={copy.morning}
                        labelValue={copy.morning.value}
                        value="morning"
                    >
                        <span className="text-app-muted text-app-label tabular-nums">{time(MORNING)}</span>
                    </ReminderChoice>
                    <ReminderChoice
                        field={SETTING_FIELD_IDS.notificationsEvening}
                        hint={copy.eveningHint}
                        label={copy.evening}
                        labelValue={copy.evening.value}
                        value="evening"
                    >
                        <span className="text-app-muted text-app-label tabular-nums">{time(EVENING)}</span>
                    </ReminderChoice>
                    <ReminderChoice
                        field={SETTING_FIELD_IDS.notificationsCustom}
                        hint={copy.customHint}
                        label={copy.custom}
                        labelValue={copy.custom.value}
                        value="custom"
                    />
                </RadioGroup>
            ) : null}
            {active && slot === "custom" ? (
                <SettingRow field={SETTING_FIELD_IDS.notificationsTime} label={copy.time} labelFor={customId}>
                    <div className="w-40 max-w-full">
                        <TimeField
                            id={customId}
                            label={copy.time.value}
                            onValue={(next) => {
                                if (next !== null) {
                                    onCustom(next);
                                }
                            }}
                            value={shown === false ? DEFAULT_CUSTOM : shown}
                        />
                    </div>
                </SettingRow>
            ) : null}
            {active ? (
                <p className="text-app-muted text-app-label py-3">
                    {copy.next({
                        time: <span className="tabular-nums">{time(shown === false ? MORNING : shown)}</span>,
                    })}
                </p>
            ) : null}
        </>
    );
}

export function Notifications() {
    const copy = useIntlayer("dashboard-notifications");
    const { sections } = useIntlayer("dashboard-settings");
    const { locale } = useLocale();
    const config = useQuery(pushConfigQuery);
    const endpointQuery = useQuery(pushEndpointQuery);
    const endpoint = endpointQuery.data ? endpointQuery.data.endpoint : null;
    const reminder = useQuery(reminderQuery(endpoint));
    const savedMinute = reminder.data ? reminder.data.dailyMinute : null;
    const saved = savedMinute === null ? false : savedMinute;
    const loadingReminder = endpointQuery.isPending || (endpoint !== null && reminder.isPending);
    const foreign = endpoint !== null && reminder.isSuccess && reminder.data === null;
    const configFailure = useKeptFailure(config.error, config.isPending);
    const endpointFailure = useKeptFailure(endpointQuery.error, endpointQuery.isPending);
    const reminderFailure = useKeptFailure(reminder.error, reminder.isPending);
    const [, reread] = useReducer((count: number) => count + 1, 0);
    const access = useSyncExternalStore<PushAccess | null>(noSubscribe, pushAccess, () => null);
    const publicKey = config.data ? config.data.publicKey : null;
    const control = useReminderControl({ endpoint, foreign, locale, onReread: reread, publicKey, saved });
    const available = access === "allowed" || access === "prompt";
    const noKey = config.data !== undefined && config.data.publicKey === null;
    const unsupported = access === "unsupported" || noKey;
    const browserLoading =
        access === null || config.isPending || (config.data === undefined && configFailure.error === null);
    const browserError = config.data === undefined ? configFailure.error : null;
    let dailyError: Error | null = null;
    let dailyRetrying = false;
    if (endpointQuery.data === undefined && endpointFailure.error !== null) {
        dailyError = endpointFailure.error;
        dailyRetrying = endpointFailure.retrying;
    } else if (endpoint !== null && reminder.data === undefined && reminderFailure.error !== null) {
        dailyError = reminderFailure.error;
        dailyRetrying = reminderFailure.retrying;
    }
    const retryDaily = () => {
        if (endpointQuery.data === undefined && endpointFailure.error !== null) {
            return endpointQuery.refetch();
        }
        return reminder.refetch();
    };
    return (
        <div className={PAGE}>
            <SectionHead title={sections.notifications} />
            <SettingsSection title={copy.browser}>
                {browserError === null ? (
                    <Skeleton loading={browserLoading}>
                        <BrowserStatus access={access} noKey={noKey} onCheckAgain={reread} />
                    </Skeleton>
                ) : (
                    <LoadError
                        error={browserError}
                        kind="panel"
                        onRetry={() => config.refetch()}
                        retrying={configFailure.retrying}
                        title={copy.loadFailed}
                    />
                )}
            </SettingsSection>
            <SettingsSection title={copy.daily}>
                {dailyError === null ? (
                    <Skeleton loading={browserLoading || loadingReminder}>
                        {unsupported ? (
                            <SettingRow field={SETTING_FIELD_IDS.notificationsDaily} label={copy.remind}>
                                <Switch aria-label={copy.remind.value} checked={false} disabled />
                            </SettingRow>
                        ) : (
                            <ReminderBody
                                available={available}
                                loadingReminder={loadingReminder}
                                onChange={control.change}
                                onCustom={control.pickCustom}
                                onPick={control.pick}
                                on={control.on}
                                shown={control.shown}
                                slot={control.slot}
                                status={control.status}
                            />
                        )}
                    </Skeleton>
                ) : (
                    <LoadError
                        error={dailyError}
                        kind="panel"
                        onRetry={retryDaily}
                        retrying={dailyRetrying}
                        title={copy.loadFailed}
                    />
                )}
            </SettingsSection>
        </div>
    );
}
