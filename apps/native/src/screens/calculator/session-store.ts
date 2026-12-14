import AsyncStorage from "@react-native-async-storage/async-storage";
import { useSyncExternalStore } from "react";

import { loadCalculatorProfiles, updateCalculatorProfiles } from "@/data/calculator-profiles";
import type { CalculatorProfile } from "@/data/calculator-profiles";
import type { CalculatorRateQuote } from "@/domain/calculator";
import { defaultShareFormat } from "@/domain/calculator-share";
import type { CalculatorShareFormat, SharePair } from "@/domain/calculator-share";

import type { RateState } from "./rate-state";

const NOTICE_KEY = "outlayr.calculator.payment-notice";

export interface ShareStart {
    intent: "request" | "share";
    pair: SharePair;
    quote: CalculatorRateQuote | null;
    rateLine: string;
}

export interface CalculatorSession {
    intent: "request" | "share";
    mode: CalculatorShareFormat;
    noticeSeen: boolean;
    pair: SharePair;
    profiles: readonly CalculatorProfile[] | null;
    profilesFailed: boolean;
    quote: CalculatorRateQuote | null;
    rate: RateState | null;
    rateLine: string;
    selectedId: string | null;
}

interface CalculatorSessionStore {
    dismissNotice: () => void;
    getSnapshot: () => CalculatorSession;
    loadNotice: () => void;
    loadProfiles: () => void;
    removeProfile: (id: string) => Promise<void>;
    reset: () => void;
    saveProfile: (profile: CalculatorProfile) => Promise<void>;
    select: (profile: CalculatorProfile | null) => void;
    setMode: (mode: CalculatorShareFormat) => void;
    setRate: (rate: RateState | null) => void;
    startShare: (start: ShareStart) => void;
    subscribe: (listener: () => void) => () => void;
}

const INITIAL: CalculatorSession = {
    intent: "share",
    mode: "text",
    noticeSeen: false,
    pair: { bottom: { amount: 0, code: "VES" }, top: { amount: 0, code: "USD" } },
    profiles: null,
    profilesFailed: false,
    quote: null,
    rate: null,
    rateLine: "",
    selectedId: null,
};

function createCalculatorSession(): CalculatorSessionStore {
    let snapshot = INITIAL;
    const listeners = new Set<() => void>();

    function commit(next: CalculatorSession) {
        snapshot = next;
        for (const listener of listeners) {
            listener();
        }
    }

    return {
        dismissNotice() {
            commit({ ...snapshot, noticeSeen: true });
            AsyncStorage.setItem(NOTICE_KEY, "1").catch(() => undefined);
        },
        getSnapshot() {
            return snapshot;
        },
        loadNotice() {
            AsyncStorage.getItem(NOTICE_KEY)
                .then((seen) => {
                    if (seen !== null) {
                        commit({ ...snapshot, noticeSeen: true });
                    }
                })
                .catch(() => undefined);
        },
        loadProfiles() {
            loadCalculatorProfiles()
                .then((profiles) => commit({ ...snapshot, profiles }))
                .catch(() => commit({ ...snapshot, profilesFailed: true }));
        },
        async removeProfile(id) {
            const profiles = await updateCalculatorProfiles((all) => all.filter((held) => held.id !== id));
            commit({ ...snapshot, profiles });
        },
        reset() {
            commit(INITIAL);
        },
        async saveProfile(profile) {
            const profiles = await updateCalculatorProfiles((all) =>
                all.some(({ id }) => id === profile.id)
                    ? all.map((held) => (held.id === profile.id ? profile : held))
                    : [...all, profile]
            );
            commit({ ...snapshot, profiles });
        },
        select(profile) {
            commit({ ...snapshot, mode: defaultShareFormat(profile), selectedId: profile?.id ?? null });
        },
        setMode(mode) {
            commit({ ...snapshot, mode });
        },
        setRate(rate) {
            commit({ ...snapshot, rate });
        },
        startShare(start) {
            commit({ ...snapshot, ...start, mode: defaultShareFormat(null), selectedId: null });
        },
        subscribe(listener) {
            listeners.add(listener);
            return () => listeners.delete(listener);
        },
    };
}

export const calculatorSession = createCalculatorSession();

export function useCalculatorSession(): CalculatorSession {
    return useSyncExternalStore(calculatorSession.subscribe, calculatorSession.getSnapshot);
}

export function useSelectedProfile(): CalculatorProfile | null {
    const { profiles, selectedId } = useCalculatorSession();
    if (selectedId === null) {
        return null;
    }
    return profiles?.find((profile) => profile.id === selectedId) ?? null;
}

/** The request sheet shows the payment details alone when a profile says so, and then it takes that sheet's title. */
export function useDetailsOnly(): boolean {
    const { mode } = useCalculatorSession();
    const selected = useSelectedProfile();
    return mode === "details" && selected !== null;
}
