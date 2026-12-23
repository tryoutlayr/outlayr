import type { BottomSheetModal } from "@expo/ui/community/bottom-sheet";
import { zonedCalendar } from "@outlayr/money/zoned-calendar";
import type { LedgerZone, ZonedCalendar } from "@outlayr/money/zoned-calendar";
import * as Cause from "effect/Cause";
import { useRef, useState } from "react";
import { Platform, ScrollView, useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { AccountPickerSheet } from "@/components/account-picker-sheet";
import { CurrencyPickerSheet } from "@/components/currency-picker-sheet";
import { SHORT_SCREEN_HEIGHT } from "@/components/first-run-parts";
import { useDatabase } from "@/contexts/local-data-context";
import { useBankAccounts } from "@/data/accounts";
import type { Account } from "@/data/accounts-core";
import { useGlobalCurrency } from "@/data/app-meta";
import { useLedgerZone } from "@/data/ledger-zone";
import { useRunway } from "@/data/runway";
import { useNow } from "@/data/use-now";
import { minorUnitsFor, roundToMinorUnits } from "@/domain/money";
import { numberToNumpad, numpadToNumber } from "@/domain/numpad";
import { DEFAULT_PATTERN, payDates, paydaysFrom, twiceOn } from "@/domain/payday";
import type { PayPattern } from "@/domain/payday";
import { useAccessibilityTextSize } from "@/hooks/use-accessibility-text-size";
import { useCreateAccount } from "@/hooks/use-pro-gate";
import { useTranslation } from "@/i18n/context";
import { useMirror } from "@/lib/lifecycle";
import { useHaptics } from "@/lib/use-haptics";
import { useReadableGutter } from "@/navigation/screen-frame";
import { SILENT } from "@/state/atom-command";
import { savePaydayCommand, setPayVariesCommand } from "@/state/payday-commands";
import { useAtomAction } from "@/state/use-atom-action";
import { useColors } from "@/theme/use-colors";
import { useMaterialColors } from "@/theme/use-material-colors";

import { PaydayFooter } from "./components/payday-footer";
import { PaydayNext } from "./components/payday-next";
import { PaydaySentenceBlock } from "./components/payday-sentence-block";
import type { PaydayPrefill, PaydayRhythmParam } from "./types";

export type { PaydayPrefill, PaydayRhythmParam } from "./types";

export interface PaydayScreenProps {
    onDirtyChange: (dirty: boolean) => void;
    onDone: () => void;
    prefill?: PaydayPrefill | null;
    rhythm: PaydayRhythmParam;
}

function initialPattern(rhythm: PaydayRhythmParam): PayPattern {
    return rhythm === "varies" ? DEFAULT_PATTERN.monthly : DEFAULT_PATTERN[rhythm];
}

function defaultNextIndex(pattern: PayPattern, today: Date, zone: LedgerZone, calendar: ZonedCalendar): number {
    const count = pattern.kind === "fortnightly" ? 2 : 3;
    const dates = payDates(pattern, today, count, zone);
    const todayKey = calendar.dayKey(today.getTime());
    const index = dates.findIndex((date) => calendar.dayKey(date.getTime()) > todayKey);
    return index === -1 ? 0 : index;
}

function prefilledNextIndex(
    pattern: PayPattern,
    next: number,
    today: Date,
    zone: LedgerZone,
    calendar: ZonedCalendar
): number {
    const count = pattern.kind === "fortnightly" ? 2 : 3;
    const choices = payDates(pattern, today, count, zone);
    const key = calendar.dayKey(next);
    const index = choices.findIndex((date) => calendar.dayKey(date.getTime()) === key);
    return index === -1 ? defaultNextIndex(pattern, today, zone, calendar) : index;
}

function palette(android: boolean, colors: ReturnType<typeof useColors>, m3: ReturnType<typeof useMaterialColors>) {
    return {
        hairline: android ? m3.outlineVariant : colors.separator,
        surfaceClass: android ? "bg-m3-surface" : "bg-background",
    };
}

export function PaydayScreen({ onDirtyChange, onDone, prefill = null, rhythm }: PaydayScreenProps) {
    const db = useDatabase();
    const t = useTranslation();
    const zone = useLedgerZone(db);
    const nowMs = useNow();
    const calendar = zonedCalendar(zone);
    const today = calendar.startOfDay(new Date(nowMs));
    const haptics = useHaptics();
    const bankAccounts = useBankAccounts(db);
    const runway = useRunway(db, nowMs);
    const globalCurrency = useGlobalCurrency(db);
    const createAccount = useCreateAccount();
    const colors = useColors();
    const m3 = useMaterialColors();
    const insets = useSafeAreaInsets();
    const gutter = useReadableGutter(20);
    const largeText = useAccessibilityTextSize();
    const { height } = useWindowDimensions();
    const android = Platform.OS === "android";

    const startingPattern = prefill?.pattern ?? initialPattern(rhythm);
    const [mode, setMode] = useState<"pattern" | "varies">(() =>
        prefill === null && rhythm === "varies" ? "varies" : "pattern"
    );
    const [pattern, setPattern] = useState<PayPattern>(() => startingPattern);
    const included = runway.accounts.filter((row) => row.included);
    const defaultAccountId = included.find((row) => row.group === "spending")?.id ?? null;
    const [accountId, setAccountId] = useState<string | null>(() => {
        if (prefill === null) {
            return defaultAccountId;
        }
        if (prefill.accountId === null) {
            return null;
        }
        return included.some((row) => row.id === prefill.accountId) ? prefill.accountId : defaultAccountId;
    });
    const [pickedCurrency, setPickedCurrency] = useState<string | null>(() => prefill?.currency ?? null);
    const [amountText, setAmountText] = useState(() =>
        prefill === null ? "" : numberToNumpad(prefill.amount, minorUnitsFor(prefill.currency))
    );
    const [nextIndex, setNextIndex] = useState(() =>
        prefill === null
            ? defaultNextIndex(startingPattern, today, zone, calendar)
            : prefilledNextIndex(prefill.pattern, prefill.next, today, zone, calendar)
    );
    const [onceDate, setOnceDate] = useState<Date | null>(null);
    const [flagged, setFlagged] = useState<"amount" | "date" | null>(null);
    const [failure, setFailure] = useState<string | null>(null);
    const [dirty, setDirty] = useState(false);
    const [saving, setSaving] = useState(false);
    const busy = useRef(false);
    const accountSheet = useRef<BottomSheetModal>(null);
    const currencySheet = useRef<BottomSheetModal>(null);

    const account = bankAccounts.find((row) => row.id === accountId) ?? null;
    const currency = pickedCurrency ?? account?.currency ?? globalCurrency;
    const minorUnits = minorUnitsFor(currency);
    const amount = numpadToNumber(amountText);
    const scale = 10 ** minorUnits;
    const hasMinorUnits = minorUnits > 0 && Math.round(amount * scale) % scale !== 0;
    const nextChoices =
        mode === "pattern" ? payDates(pattern, today, pattern.kind === "fortnightly" ? 2 : 3, zone) : [];
    const resolvedNextIndex = nextChoices.length === 0 ? 0 : Math.min(nextIndex, nextChoices.length - 1);
    const nextDate = nextChoices[resolvedNextIndex] ?? today;
    const upcoming = mode === "pattern" ? paydaysFrom(pattern, nextDate, 3, zone) : [];
    const currentRhythm: PaydayRhythmParam = mode === "varies" ? "varies" : pattern.kind;
    const { hairline, surfaceClass } = palette(android, colors, m3);

    const edit = () => {
        setDirty(true);
        setFlagged(null);
        setFailure(null);
    };

    useMirror([dirty], () => {
        onDirtyChange(dirty);
    });

    const onSaveFailure = (cause: Cause.Cause<unknown>) => {
        console.error("Failed to save the payday", Cause.squash(cause));
        haptics("error");
        busy.current = false;
        setSaving(false);
        setFailure(t("payday.error.saveFailed"));
    };
    const savePayday = useAtomAction(
        savePaydayCommand,
        {
            onFailure: onSaveFailure,
            onSuccess: () => {
                haptics("success");
                onDone();
            },
        },
        SILENT
    );
    const keepBillsOnly = useAtomAction(
        setPayVariesCommand,
        {
            onFailure: onSaveFailure,
            onSuccess: () => {
                haptics("success");
                onDone();
            },
        },
        SILENT
    );

    const setNextPattern = (next: PayPattern) => {
        setPattern(next);
        setNextIndex(defaultNextIndex(next, today, zone, calendar));
    };

    const chooseRhythm = (next: PaydayRhythmParam) => {
        if (next === currentRhythm) {
            return;
        }
        edit();
        if (next === "varies") {
            setMode("varies");
            return;
        }
        setMode("pattern");
        setNextPattern(DEFAULT_PATTERN[next]);
    };

    const chooseDay = (day: number) => {
        if (pattern.kind === "monthly" && pattern.day !== day) {
            edit();
            setNextPattern({ day, kind: "monthly" });
        } else if (pattern.kind === "twice" && pattern.days[0] !== day) {
            edit();
            setNextPattern(twiceOn(day, pattern.days[1]));
        }
    };

    const chooseSecond = (day: number) => {
        if (pattern.kind === "twice" && pattern.days[1] !== day) {
            edit();
            setNextPattern(twiceOn(pattern.days[0], day));
        }
    };

    const chooseWeekday = (weekday: number) => {
        if ((pattern.kind === "weekly" || pattern.kind === "fortnightly") && pattern.weekday !== weekday) {
            edit();
            setNextPattern(pattern.kind === "weekly" ? { kind: "weekly", weekday } : { kind: "fortnightly", weekday });
        }
    };

    const chooseNext = (index: number) => {
        if (index !== resolvedNextIndex) {
            edit();
            setNextIndex(index);
        }
    };

    const chooseAccount = (picked: Account | null) => {
        const nextId = picked?.id ?? null;
        if (nextId !== accountId) {
            edit();
            setAccountId(nextId);
        }
    };

    const chooseCurrency = (code: string) => {
        if (code !== currency) {
            edit();
            setPickedCurrency(code);
        }
    };

    const chooseDate = (next: Date) => {
        const day = calendar.startOfDay(next);
        const dayKey = calendar.dayKey(day.getTime());
        const past = dayKey < calendar.dayKey(today.getTime());
        const same = onceDate !== null && dayKey === calendar.dayKey(onceDate.getTime());
        if (past || same) {
            return;
        }
        edit();
        setOnceDate(day);
    };

    const changeAmount = (next: string) => {
        edit();
        setAmountText(next);
    };

    const submit = () => {
        if (busy.current) {
            return;
        }
        const rounded = roundToMinorUnits(amount, currency);
        if (!(rounded > 0)) {
            haptics("error");
            setFailure(null);
            setFlagged("amount");
            return;
        }
        if (mode === "varies" && onceDate === null) {
            haptics("error");
            setFailure(null);
            setFlagged("date");
            return;
        }
        setFailure(null);
        setFlagged(null);
        busy.current = true;
        setSaving(true);
        savePayday({
            accountId: account?.id ?? null,
            amount: rounded,
            categoryId: prefill?.categoryId,
            currency,
            db,
            name: prefill?.name ?? t("payday.title"),
            next: mode === "varies" ? (onceDate ?? today) : nextDate,
            pattern: mode === "varies" ? null : pattern,
        });
    };

    const keepBills = () => {
        if (!busy.current) {
            setFailure(null);
            setFlagged(null);
            busy.current = true;
            setSaving(true);
            keepBillsOnly({ db });
        }
    };

    const nextRow =
        mode === "pattern" ? (
            <PaydayNext
                choices={nextChoices}
                hairline={hairline}
                onPick={chooseNext}
                selectedIndex={resolvedNextIndex}
                upcoming={upcoming}
                zone={zone}
            />
        ) : null;
    const footer = (
        <PaydayFooter
            amountText={amountText}
            currency={currency}
            failure={failure}
            keepLabel={t("payday.varies.keep")}
            minorUnits={minorUnits}
            onChangeAmount={changeAmount}
            onKeep={keepBills}
            onSave={submit}
            saveLabel={t(mode === "varies" ? "payday.varies.save" : "payday.save")}
            saving={saving}
            showKeep={mode === "varies"}
        />
    );
    const sentence = (
        <PaydaySentenceBlock
            account={account}
            amount={amount}
            amountText={amountText}
            currency={currency}
            flagged={flagged}
            hasMinorUnits={hasMinorUnits}
            mode={mode}
            onceDate={onceDate}
            onAccount={() => accountSheet.current?.present()}
            onChooseDate={chooseDate}
            onChooseDay={chooseDay}
            onChooseRhythm={chooseRhythm}
            onChooseSecond={chooseSecond}
            onChooseWeekday={chooseWeekday}
            onCurrency={() => currencySheet.current?.present()}
            pattern={pattern}
            today={today}
            zone={zone}
        />
    );

    const sheets = (
        <>
            <AccountPickerSheet
                // Pay into an account Runway leaves out would save, and Runway would still ask for a payday.
                accounts={bankAccounts.filter((row) => included.some(({ id }) => id === row.id))}
                db={db}
                onCreate={() => {
                    accountSheet.current?.dismiss();
                    createAccount();
                }}
                onSelect={chooseAccount}
                ref={accountSheet}
                selectedId={account?.id ?? null}
            />
            <CurrencyPickerSheet
                onSelect={(code) => {
                    currencySheet.current?.dismiss();
                    chooseCurrency(code);
                }}
                ref={currencySheet}
                selected={currency}
            />
        </>
    );

    // Pinned on a short screen, the keypad would cover the date this mode requires.
    if (largeText || (mode === "varies" && height < SHORT_SCREEN_HEIGHT)) {
        return (
            <View className={`flex-1 ${surfaceClass}`}>
                <ScrollView
                    className="flex-1"
                    contentContainerStyle={{
                        paddingBottom: insets.bottom + 24,
                        paddingHorizontal: gutter,
                        paddingTop: 8,
                    }}
                    contentInsetAdjustmentBehavior="automatic"
                    keyboardShouldPersistTaps="handled"
                >
                    {sentence}
                    {nextRow}
                    <View className="pt-4">{footer}</View>
                </ScrollView>
                {sheets}
            </View>
        );
    }

    return (
        <View className={`flex-1 ${surfaceClass}`}>
            <ScrollView
                className="flex-1"
                contentContainerStyle={{ paddingBottom: 12, paddingHorizontal: gutter }}
                contentInsetAdjustmentBehavior="automatic"
                keyboardShouldPersistTaps="handled"
            >
                {sentence}
                {nextRow}
            </ScrollView>
            <View style={{ paddingBottom: insets.bottom + 12, paddingHorizontal: gutter }}>{footer}</View>
            {sheets}
        </View>
    );
}
