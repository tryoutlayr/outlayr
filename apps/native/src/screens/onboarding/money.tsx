import type { BottomSheetModal } from "@expo/ui/community/bottom-sheet";
import { isPerson } from "@outlayr/money/account-kind";
import { currencyDisplayFor, isPickableCurrency } from "@outlayr/money/currency";
import * as Cause from "effect/Cause";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { Button } from "panelui-native/components/button";
import { useRef, useState } from "react";
import { Pressable, ScrollView, View } from "react-native";
import Animated, { useReducedMotion } from "react-native-reanimated";
import { useCSSVariable } from "uniwind";

import { AccountPickMark } from "@/components/account-pick-mark";
import { CurrencyPickerSheet } from "@/components/currency-picker-sheet";
import { FirstRun } from "@/components/first-run";
import { FirstRunCheck } from "@/components/first-run-check";
import { riseEntering } from "@/components/first-run-motion";
import { MonoLabel } from "@/components/mono-label";
import { Text } from "@/components/text";
import { useDatabase } from "@/contexts/local-data-context";
import { useAccounts } from "@/data/accounts";
import { useGlobalCurrency, useMeta } from "@/data/app-meta";
import { accountPicksFor, CASH_PICK, splitByFreeLimits } from "@/domain/onboarding-accounts";
import type { AccountPick } from "@/domain/onboarding-accounts";
import type { OnboardingArm } from "@/domain/onboarding-arm";
import { nextAfterMoney } from "@/domain/onboarding-steps";
import { FREE_ACCOUNTS, FREE_CURRENCIES } from "@/domain/pro-limits";
import { useLongWait } from "@/hooks/use-long-wait";
import { useShortOnboarding } from "@/hooks/use-onboarding-arm";
import { useProConfirmed } from "@/hooks/use-pro-locked";
import { useRegionCode } from "@/hooks/use-region-code";
import { useLanguage, useTranslation } from "@/i18n/context";
import { firstLocale } from "@/i18n/device-language";
import { useHaptics } from "@/lib/use-haptics";
import { SILENT } from "@/state/atom-command";
import { saveOnboardingMoneyCommand } from "@/state/onboarding-commands";
import { useReopening } from "@/state/onboarding-reopen";
import { useAtomAction } from "@/state/use-atom-action";

import { LiveReceipt } from "./live-receipt";
import { SHORT_STEP_PROGRESS, STEP_PROGRESS } from "./progress";
import { receiptMoneyValue } from "./receipt-parts";

const accountKey = (name: string, currency: string) => `${name}\u0000${currency}`;

function PickRow({
    checked,
    disabled,
    onToggle,
    pick,
}: {
    checked: boolean;
    disabled: boolean;
    onToggle: () => void;
    pick: AccountPick;
}) {
    // SAFETY: declared in global.css for both schemes, so it always resolves.
    const [muted] = useCSSVariable(["--color-fr-muted"]) as [string];
    return (
        <Pressable
            accessibilityRole="checkbox"
            accessibilityState={{ checked, disabled }}
            className="border-fr-rule flex-row items-center gap-3.5 border-b py-2.5 active:opacity-60"
            disabled={disabled}
            onPress={onToggle}
        >
            <AccountPickMark domain={pick.domain} muted={muted} />
            <Text className="text-body text-fr-ink flex-1" numberOfLines={1}>
                {pick.label}
            </Text>
            <FirstRunCheck checked={checked} variant="checkbox" />
        </Pressable>
    );
}

export function currencyName(code: string, language: string) {
    try {
        const name = new Intl.DisplayNames([language], { type: "currency", fallback: "none" }).of(code);
        if (name) {
            return name.charAt(0).toLocaleUpperCase(language) + name.slice(1);
        }
    } catch {
        // Some native runtimes lack currency display names.
    }
    return currencyDisplayFor(code).name;
}

/** What the money step reads and saves, whichever flow draws it. */
export function useMoneyStep(arm: OnboardingArm) {
    const db = useDatabase();
    const router = useRouter();
    const t = useTranslation();
    const haptics = useHaptics();
    const region = useRegionCode();
    const stored = useGlobalCurrency(db);
    const waitingBefore = useMeta(db, "onboardingWaitingAccounts");
    const { edit } = useLocalSearchParams<{ edit?: string }>();
    const editing = edit === "1";
    const sheet = useRef<BottomSheetModal>(null);
    const chosen = useMeta(db, "currencyChosen");
    const [code, setCode] = useState(() => {
        const local = arm === "short" && !chosen ? firstLocale()?.currencyCode : null;
        return local && isPickableCurrency(local) ? local : stored;
    });
    // Free limits until Pro is confirmed: a stalled store lookup must not let a Free user past both caps.
    const locked = !useProConfirmed();
    // People share the free account cap but never claim a currency, so only they stay out of `heldKeys`.
    const accounts = useAccounts(db);
    const held = accounts.filter((account) => !isPerson(account));
    const heldKeys = new Set(held.map((account) => accountKey(account.name, account.currency)));
    const isHeld = (pick: AccountPick) => heldKeys.has(accountKey(pick.label, pick.currency));
    const picks = accountPicksFor(region, code, t("onboarding.accounts.cash"));
    const [picked, setPicked] = useState<ReadonlySet<string>>(
        // Cash is only the first visit's default: an edit from the plan must not bring back a Cash they skipped.
        () => new Set([...(editing ? [] : [CASH_PICK]), ...waitingBefore.map((pick) => pick.id)])
    );
    const [hop, setHop] = useState(0);
    const [saving, setSaving] = useState(false);
    const onScreen = useRef(true);
    const [failed, setFailed] = useState(false);
    const slow = useLongWait(saving);

    useFocusEffect(() => {
        onScreen.current = true;
        setSaving(false);
        setFailed(false);
        return () => {
            onScreen.current = false;
        };
    });

    const fresh = picks.filter((pick) => picked.has(pick.id) && !isHeld(pick));
    const { now, waiting } = splitByFreeLimits(fresh, accounts, locked);
    const liveMoney = receiptMoneyValue(
        [...held.map((account) => account.name), ...fresh.map((pick) => pick.label)],
        code
    );

    const saveMoney = useAtomAction(
        saveOnboardingMoneyCommand,
        {
            onFailure: (cause) => {
                console.error("Saving the onboarding money failed", Cause.squash(cause));
                haptics("error");
                setFailed(true);
            },
            onSettled: () => setSaving(false),
            onSuccess: () => {
                if (!onScreen.current) {
                    return;
                }
                if (editing) {
                    router.back();
                    return;
                }
                router.push(nextAfterMoney(arm));
            },
        },
        SILENT
    );

    const toggle = (id: string) => {
        setPicked((before) => {
            const after = new Set(before);
            if (!after.delete(id)) {
                after.add(id);
            }
            return after;
        });
        setHop((count) => count + 1);
    };

    const save = (later: boolean) => {
        if (saving) {
            return;
        }
        setSaving(true);
        setFailed(false);
        saveMoney(later ? { code, db, now: [], waiting: [] } : { code, db, now, waiting });
    };

    const picker = (
        <CurrencyPickerSheet
            onSelect={(next) => {
                setCode(next);
                sheet.current?.dismiss();
            }}
            ref={sheet}
            selected={code}
        />
    );
    const overFree =
        waiting.length > 0
            ? t("onboarding.accounts.overFree", {
                  accounts: FREE_ACCOUNTS,
                  count: waiting.length,
                  currencies: FREE_CURRENCIES,
              })
            : undefined;

    return {
        code,
        failed,
        hop,
        isChecked: (pick: AccountPick) => isHeld(pick) || picked.has(pick.id),
        isHeld,
        liveMoney,
        openCurrencies: () => sheet.current?.present(),
        overFree,
        picker,
        picks,
        save,
        saving,
        slow,
        toggle,
    };
}

export function OnboardingMoney() {
    const short = useShortOnboarding();
    const { language } = useLanguage();
    const t = useTranslation();
    const reduced = useReducedMotion();
    const reopening = useReopening();
    const {
        code,
        failed,
        hop,
        isChecked,
        isHeld,
        liveMoney,
        openCurrencies,
        overFree,
        picker,
        picks,
        save,
        saving,
        slow,
        toggle,
    } = useMoneyStep(short ? "short" : "current");

    if (short) {
        return (
            <FirstRun
                action={{ disabled: saving, label: t("onboarding.currency.confirm"), onPress: () => save(true) }}
                error={failed ? t("onboarding.currency.saveFailed.body") : null}
                layout="stage"
                ori={{ pose: "point" }}
                progress={SHORT_STEP_PROGRESS.money}
                title={t("onboarding.currency.title")}
            >
                <View className="gap-2 pt-3">
                    <View className="border-fr-rule border-y py-5">
                        <Text className="text-body font-sans-medium text-fr-ink text-center">
                            {`${code} · ${currencyName(code, language)}`}
                        </Text>
                    </View>
                    <Button className="rounded-full" disabled={saving} onPress={openCurrencies} variant="ghost">
                        <Text className="font-sans-medium text-body text-fr-ink">
                            {t("onboarding.currency.change")}
                        </Text>
                    </Button>
                    {picker}
                </View>
            </FirstRun>
        );
    }

    return (
        <FirstRun
            action={{
                disabled: saving,
                label: slow ? t("onboarding.accounts.creating") : t("common.continue"),
                onPress: () => save(false),
            }}
            error={failed ? t("onboarding.accounts.failed") : null}
            aside={<LiveReceipt live={{ value: liveMoney }} ori={{ hop, pose: "point" }} through="money" />}
            footnote={overFree}
            layout="beside"
            ori={{ hop, pose: "point" }}
            progress={STEP_PROGRESS.money}
            staggered
            skip={{ label: t("onboarding.accounts.skip"), onPress: () => save(true) }}
            title={t("onboarding.accounts.title")}
        >
            <View className="flex-1">
                <Animated.View entering={riseEntering(2, reduced, reopening)}>
                    <Pressable
                        accessibilityHint={t("onboarding.currency.openHint")}
                        accessibilityRole="button"
                        className="border-fr-rule mb-1 flex-row items-center justify-between border-y py-3.5 active:opacity-60"
                        onPress={openCurrencies}
                    >
                        <Text className="text-body text-fr-ink">
                            {t("onboarding.money.totals", { currency: currencyDisplayFor(code).name })}
                        </Text>
                        <MonoLabel className="text-fr-muted">{t("onboarding.currency.change")}</MonoLabel>
                    </Pressable>
                </Animated.View>
                <ScrollView alwaysBounceVertical={false} className="flex-1">
                    {picks.map((pick, index) => (
                        <Animated.View entering={riseEntering(3 + index, reduced, reopening)} key={pick.id}>
                            <PickRow
                                checked={isChecked(pick)}
                                disabled={isHeld(pick) || saving}
                                onToggle={() => toggle(pick.id)}
                                pick={pick}
                            />
                        </Animated.View>
                    ))}
                </ScrollView>
                {picker}
            </View>
        </FirstRun>
    );
}
