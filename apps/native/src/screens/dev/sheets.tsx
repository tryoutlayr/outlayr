import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import { Redirect, useLocalSearchParams, useRouter } from "expo-router";
import { useRef } from "react";
import type { ComponentType } from "react";
import { ScrollView, View } from "react-native";

import { AiConsentGate, AiConsentPromptSheet } from "@/components/ai-consent";
import { FreeSyncSheetView } from "@/components/free-sync-sheet";
import { PolicyNoticeSheetView } from "@/components/policy-notice-sheet";
import { ProductNewsSheetView } from "@/components/product-news-sheet";
import { UpdateRequiredView } from "@/components/update-required-gate";
import { UpdateSheetView } from "@/components/update-sheet";
import { useDatabase } from "@/contexts/local-data-context";
import { Meta } from "@/data/app-meta-core";
import { writeAutologAccess, writeAutologWaiting } from "@/data/autolog-cap-core";
import { autologMonthKey } from "@/domain/autolog-cap";
import { paywallHref } from "@/domain/paywall-trigger";
import { FREE_FILLED_PER_MONTH } from "@/domain/pro-limits";
import { useOnMount } from "@/lib/lifecycle";
import { DictateFixture } from "@/screens/dev/dictate-fixture";
import {
    OriAnswerFixture,
    OriFixture,
    OriFlowFixture,
    OriGuideFixture,
    OriOpeningFixture,
    OriTodayFixture,
    OriPlanFixture,
} from "@/screens/dev/ori-fixture";
import type { OriFixtureState } from "@/screens/dev/ori-fixture";
import { PRO_STATUS_STATES, ProStatusFixture } from "@/screens/dev/pro-status-fixture";
import { ReceiptReviewFixture } from "@/screens/dev/receipt-review-fixture";
import { ResearchFixture } from "@/screens/dev/research-fixture";
import { heldCapturesFixture, TERMS_NOTICE_FIXTURE, UPDATE_FIXTURE } from "@/screens/dev/sheets-fixtures";
import { VoiceAccountFixture } from "@/screens/dev/voice-account-fixture";
import { FirstWeekCard } from "@/screens/log/components/log-first-week";
import { NewYearCard } from "@/screens/log/components/log-new-year";
import { LogSuggestPrompt } from "@/screens/log/components/log-suggest-prompt";
import { ProductNewsSignupView } from "@/screens/product-news/signup";

const SHEETS = [
    "terms",
    "update",
    "update-required",
    "ai-consent",
    "voice-consent",
    "receipt-consent",
    "receipt-review",
    "log-suggest",
    "session-ended",
    "pro",
    "held-autolog",
    "autolog-nudge",
    "autolog-paused",
    "free-sync",
    "product-news",
    "product-news-signup",
    "voice-account",
    "dictate",
    "ori-flow",
    "ori-guide",
    "ori-opening",
    "ori-today",
    "ori-today-math",
    "ori-today-notice",
    "ori-today-quiet",
    "ori-today-clear",
    "ori-review",
    "ori-amount",
    "ori-answer",
    "ori-plan",
    "ori-offtopic",
    "ori-unsupported",
    "ori-offline",
    "ori-nopurchase",
    "ori-unreadable",
    "ori-installments",
    "first-week",
    "new-year",
    "research-shortcut",
    "research-entry",
    "research-entry-sheet",
    "research-automatic",
    "research-automatic-sheet",
] as const;
const isSheet = Schema.is(Schema.Literals(SHEETS));
const isProStatusState = Schema.is(Schema.Literals(PRO_STATUS_STATES));

const ORI_STATES: Partial<Record<(typeof SHEETS)[number], OriFixtureState>> = {
    "ori-amount": "amount",
    "ori-installments": "installments",
    "ori-nopurchase": "nopurchase",
    "ori-offline": "offline",
    "ori-offtopic": "offtopic",
    "ori-review": "review",
    "ori-unreadable": "unreadable",
    "ori-unsupported": "unsupported",
};

const ORI_FIXTURES: Partial<Record<(typeof SHEETS)[number], ComponentType<{ matching?: string; state?: string }>>> = {
    "ori-answer": OriAnswerFixture,
    dictate: DictateFixture,
    "ori-flow": OriFlowFixture,
    "ori-guide": OriGuideFixture,
    "ori-opening": OriOpeningFixture,
    "ori-today": () => <OriTodayFixture mode="short" />,
    "ori-today-notice": () => <OriTodayFixture mode="notice" />,
    "ori-today-math": () => <OriTodayFixture mode="math" />,
    "ori-today-quiet": () => <OriTodayFixture mode="quiet" />,
    "ori-today-clear": () => <OriTodayFixture mode="clear" />,
    "ori-plan": OriPlanFixture,
};

export function DevSheets() {
    const { matching, sheet, state } = useLocalSearchParams<{ matching?: string; sheet?: string; state?: string }>();
    const router = useRouter();
    const closing = useRef(false);
    if (!__DEV__ || !isSheet(sheet)) {
        return <Redirect href="/" />;
    }
    const proState = isProStatusState(state) ? state : "annual";
    const oriState = ORI_STATES[sheet];
    const Ori = ORI_FIXTURES[sheet];
    const close = () => {
        if (closing.current) {
            return;
        }
        closing.current = true;
        if (router.canGoBack()) {
            router.back();
        } else {
            router.replace("/");
        }
    };
    return (
        <View className="bg-background flex-1">
            {sheet === "terms" ? (
                <PolicyNoticeSheetView notices={[TERMS_NOTICE_FIXTURE]} onAcknowledge={close} open />
            ) : null}
            {sheet === "update" ? (
                <UpdateSheetView onApply={close} onDismiss={close} open state="idle" update={UPDATE_FIXTURE} />
            ) : null}
            {sheet === "update-required" ? (
                <UpdateRequiredView current="1.22.0" minimum="1.30.0" onOpen={close} />
            ) : null}
            {sheet === "ai-consent" ? <AiConsentPromptSheet onAnswer={close} open /> : null}
            {sheet === "voice-consent" ? <AiConsentGate ask="voice" /> : null}
            {sheet === "receipt-consent" ? <AiConsentPromptSheet ask="receipt" onAnswer={close} open /> : null}
            {sheet === "receipt-review" ? <ReceiptReviewFixture paid={state === "card" ? "card" : "cash"} /> : null}
            {sheet === "log-suggest" ? (
                <ScrollView contentContainerClassName="pt-safe pb-safe-offset-6 px-4">
                    <LogSuggestPrompt onAnswer={close} />
                </ScrollView>
            ) : null}
            {sheet === "session-ended" ? <SessionEndedFixture /> : null}
            {sheet === "pro" ? <ProStatusFixture onLeave={close} state={proState} /> : null}
            {sheet === "held-autolog" ? <HeldAutologFixture /> : null}
            {sheet === "autolog-nudge" ? <FreeAutologFixture state="nudge" /> : null}
            {sheet === "autolog-paused" ? <FreeAutologFixture state="paused" /> : null}
            {sheet === "free-sync" ? <FreeSyncSheetView onSeen={close} onTurnOn={close} open /> : null}
            {sheet === "product-news" ? <ProductNewsSheetView onAnswer={close} open /> : null}
            {sheet === "product-news-signup" ? (
                <ProductNewsSignupView email="alex@example.com" initialOn onContinue={close} />
            ) : null}
            {sheet === "first-week" ? (
                <ScrollView contentContainerClassName="pt-safe pb-safe-offset-6 px-4">
                    <FirstWeekCard
                        onClose={close}
                        onOpen={() => router.push(paywallHref("first_week"))}
                        week={{ categories: 7, days: 6, entries: 31 }}
                    />
                </ScrollView>
            ) : null}
            {sheet === "new-year" ? (
                <ScrollView contentContainerClassName="pt-safe pb-safe-offset-6 px-4">
                    <NewYearCard
                        onClose={close}
                        onOpen={() => router.push(paywallHref("new_year_2027"))}
                        percent={42}
                    />
                </ScrollView>
            ) : null}
            {sheet === "voice-account" ? <VoiceAccountFixture onDone={close} spoken={state ?? "Zelle"} /> : null}
            {oriState === undefined ? null : <OriFixture state={oriState} />}
            {Ori === undefined ? null : <Ori matching={matching} state={state} />}
            {sheet === "research-shortcut" ? <ResearchFixture kind="shortcut" /> : null}
            {sheet === "research-entry" ? <ResearchFixture kind="entry" /> : null}
            {sheet === "research-entry-sheet" ? <ResearchFixture kind="entry" startOpen /> : null}
            {sheet === "research-automatic" ? <ResearchFixture kind="automatic" /> : null}
            {sheet === "research-automatic-sheet" ? <ResearchFixture kind="automatic" startOpen /> : null}
        </View>
    );
}

// A server-refused session cannot be staged on a simulator, so this writes the two flags a refused pass leaves.
function SessionEndedFixture() {
    const db = useDatabase();
    const router = useRouter();
    useOnMount(() => {
        void Effect.runPromise(
            Meta.set(db, "syncEnabled", true).pipe(
                Effect.andThen(Meta.set(db, "syncSignedOut", true)),
                Effect.andThen(Effect.sync(() => router.replace("/settings/sync")))
            )
        );
    });
    return null;
}

// Captures held on Free and an open plan, the state a resubscribe leaves; it cannot be staged without a real lapse.
function HeldAutologFixture() {
    const db = useDatabase();
    const router = useRouter();
    useOnMount(() => {
        void Effect.runPromise(
            writeAutologWaiting(db, heldCapturesFixture(Date.now())).pipe(
                Effect.andThen(writeAutologAccess(db, "open")),
                Effect.andThen(Effect.sync(() => router.replace("/")))
            )
        );
    });
    return null;
}

// A free month five short of the cap, or full with captures held; staging either for real takes a month of alerts.
function FreeAutologFixture({ state }: { state: "nudge" | "paused" }) {
    const db = useDatabase();
    const router = useRouter();
    useOnMount(() => {
        const now = Date.now();
        const used = state === "nudge" ? FREE_FILLED_PER_MONTH - 5 : FREE_FILLED_PER_MONTH;
        const month = autologMonthKey(now);
        void Effect.runPromise(
            Meta.set(db, "autologUsage", { [month]: { held: state === "paused", used } }).pipe(
                Effect.andThen(Meta.remove(db, ["autologNudge"])),
                Effect.andThen(writeAutologWaiting(db, state === "paused" ? heldCapturesFixture(now) : [])),
                Effect.andThen(writeAutologAccess(db, "free")),
                Effect.andThen(Effect.sync(() => router.replace("/")))
            )
        );
    });
    return null;
}
