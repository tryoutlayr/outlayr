import { DEVICE_ZONE } from "@outlayr/money/zoned-calendar";
import { Redirect, useRouter } from "expo-router";
import { useState } from "react";
import { View } from "react-native";
import { useSharedValue, withSequence, withTiming } from "react-native-reanimated";

import { DictateView } from "@/components/ori/dictate-view";
import { useNow } from "@/data/use-now";
import { pendingCategoryFor } from "@/domain/category-presets";
import { mergeDictation } from "@/domain/dictation";
import type { ResolvedVoiceEntry } from "@/domain/voice-entry";
import { useMirror, useTimers } from "@/lib/lifecycle";

const WORDS = "That was cash too. And twelve for the taxi, that one with Zelle".split(" ");

/** Its own route, so it opens in the same modal card as `transactions/dictate`. */
export function DevDictate() {
    return __DEV__ ? <DictateFixture /> : <Redirect href="/" />;
}

function DictateFixture() {
    const router = useRouter();
    const [listening, setListening] = useState(true);
    const [word, setWord] = useState(0);
    const timers = useTimers();
    const level = useSharedValue(0);
    const now = useNow();
    useMirror([listening, word], () => {
        if (listening && word < WORDS.length) {
            return timers.after(340, () => {
                level.set(withSequence(withTiming(0.8, { duration: 90 }), withTiming(0.2, { duration: 150 })));
                setWord(word + 1);
            });
        }
        return undefined;
    });
    const entry = (
        merchant: string,
        categoryId: string,
        amount: number,
        accountId: string | null
    ): ResolvedVoiceEntry => ({
        accountId,
        accountUnresolved: accountId === null,
        amount,
        categoryId,
        categoryUnresolved: false,
        currency: "USD",
        date: new Date(now),
        details: null,
        domain: null,
        income: false,
        kind: "entry",
        merchant,
        pendingCategory: null,
        recurrence: null,
        spokenAccount: null,
    });
    const coffee = entry("Coffee", "Dining out", 4.5, "Cash");
    const market = entry("Mercado", "Groceries", 32, null);
    const taxi = entry("Taxi", "Transport", 12, "Zelle");
    const first = mergeDictation([], [coffee, market]);
    const rows = listening
        ? first
        : mergeDictation(first, [coffee, { ...market, accountId: "Cash", accountUnresolved: false }, taxi]);
    const close = () => router.back();
    return (
        <View className="flex-1">
            <DictateView
                accountName={(name) => name}
                category={(name) => pendingCategoryFor(name, null)}
                level={level}
                listening={listening}
                rows={rows}
                words={WORDS.slice(0, word).join(" ")}
                zone={DEVICE_ZONE}
                onClose={close}
                onEdit={() => undefined}
                onFinish={() => setListening(false)}
                onMore={() => {
                    setWord(0);
                    setListening(true);
                }}
                onSave={close}
            />
        </View>
    );
}
