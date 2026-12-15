import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Effect from "effect/Effect";
import { afterEach, beforeEach, expect, test, vi } from "vite-plus/test";

import { Meta } from "@/data/app-meta-core";
import { finishOnboarding } from "@/data/onboarding-core";
import { migratedDatabase } from "@/db/test-database";
import { DAY_MS, EXPERIMENT, QUIET_MS, RESEARCH_CHOICES, SURVEYS } from "@/domain/research";
import type { ResearchSurvey } from "@/domain/research";

import { trackAutologSetup } from "./autolog-events";
import { nextSurvey, prepareShortcut, rememberAttempt, surveySession, takeShortcut } from "./research";

const sdk = vi.hoisted(() => ({
    allowed: true,
    id: "guest",
    variant: "test" as string | boolean,
    errors: false,
    targeted: true,
    sent: [] as { event: string; properties: Record<string, unknown> }[],
}));
vi.mock("@/lib/posthog", () => {
    const client = {
        getDistinctId: () => sdk.id,
        getAnonymousId: () => sdk.id,
        reloadFeatureFlagsAsync: async () => ({ errorsLoading: sdk.errors }),
        capture: (event: string, properties: Record<string, unknown>) => sdk.sent.push({ event, properties }),
        getFeatureFlag(key: string, options: { sendFeatureFlagEvent: boolean }) {
            if (key !== EXPERIMENT) {
                return sdk.targeted;
            }
            if (options.sendFeatureFlagEvent) {
                sdk.sent.push({ event: "$feature_flag_called", properties: { variant: sdk.variant } });
            }
            return sdk.variant;
        },
    };
    return { posthog: client, researchClient: () => (sdk.allowed ? client : null) };
});

function definition(kind: ResearchSurvey) {
    const survey = SURVEYS[kind];
    return {
        id: survey.id,
        type: "api",
        current_iteration: null,
        conditions: { seenSurveyWaitPeriodInDays: 7 },
        schedule: "once",
        internal_targeting_flag_key: survey.flag,
        start_date: "2026-12-14T00:00:00Z",
        end_date: null,
        questions: [
            {
                id: survey.questionId,
                type: "single_choice",
                question: survey.question,
                hasOpenChoice: false,
                choices: RESEARCH_CHOICES[kind].map(({ choice }) => choice),
            },
        ],
    };
}

const { signal } = new AbortController();
const check = () => nextSurvey(sdk.id, signal);
let start = Date.UTC(2027, 0, 1);

beforeEach(async () => {
    await AsyncStorage.clear();
    start += 40 * DAY_MS;
    vi.setSystemTime(start);
    Object.assign(sdk, { allowed: true, id: "guest", variant: "test", errors: false, targeted: true, sent: [] });
    vi.stubGlobal("fetch", async () => Response.json({ surveys: [definition("entry"), definition("automatic")] }));
});
afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
});

async function complete(share = true, via: "flow" | "existingAccount" = "flow") {
    const db = migratedDatabase();
    await Effect.runPromise(Meta.set(db, "shareAnalytics", share));
    await Effect.runPromise(finishOnboarding(db, via));
    await Effect.runPromise(finishOnboarding(db, via));
}

test.each(["test", "control"])(
    "exposes %s before completion once and keeps feedback out of the outcome window",
    async (variant) => {
        sdk.variant = variant;
        rememberAttempt("entry");
        prepareShortcut();
        await complete();
        expect(sdk.sent).toStrictEqual([
            { event: "$feature_flag_called", properties: { variant } },
            { event: "onboarding_completed", properties: { via: "flow" } },
        ]);
        expect(takeShortcut(sdk.id)).toBe(variant === "test");
        expect(takeShortcut(sdk.id)).toBe(false);
        vi.setSystemTime(start + QUIET_MS - 1);
        await expect(check()).resolves.toBeNull();
        vi.setSystemTime(start + QUIET_MS);
        await expect(check()).resolves.toBe("entry");
    }
);

test.each(["skipped", "existingAccount", "withdrawn", "changed identity", "stale", "off"])(
    "does not enroll a %s visitor",
    async (reason) => {
        sdk.errors = reason === "stale";
        if (reason === "off") {
            sdk.variant = false;
        }
        if (reason !== "skipped") {
            prepareShortcut();
        }
        if (reason === "changed identity") {
            sdk.id = "account";
        }
        await complete(reason !== "withdrawn", reason === "existingAccount" ? "existingAccount" : "flow");
        expect(sdk.sent.map((item) => item.event)).toStrictEqual(["onboarding_completed"]);
        expect(takeShortcut(sdk.id)).toBe(false);
    }
);

test("requires a setup decision, waits a day and refuses a paused or reordered survey", async () => {
    const setup = { surface: "settings", trigger: "bank_texts" } as const;
    trackAutologSetup({ ...setup, outcome: "started" });
    vi.setSystemTime(start + DAY_MS);
    await expect(check()).resolves.toBeNull();
    trackAutologSetup({ ...setup, outcome: "denied" });
    await expect(check()).resolves.toBeNull();
    vi.setSystemTime(start + 2 * DAY_MS);
    sdk.errors = true;
    await expect(check()).resolves.toBeNull();
    sdk.errors = false;
    await expect(check()).resolves.toBeNull();
    vi.setSystemTime(start + 3 * DAY_MS);
    await expect(check()).resolves.toBe("automatic");
    await expect(check()).resolves.toBeNull();
    vi.setSystemTime(start + 4 * DAY_MS);
    const survey = definition("automatic");
    const questions = survey.questions.map((q) => ({ ...q, choices: [...q.choices].reverse() }));
    vi.stubGlobal("fetch", async () =>
        Response.json({
            surveys: [
                { ...survey, questions },
                { ...survey, end_date: "2026-12-15" },
            ],
        })
    );
    await expect(check()).resolves.toBeNull();
});

test("sends only the selected canonical option once and enforces both frequency limits", async () => {
    rememberAttempt("entry");
    rememberAttempt("automatic");
    await check();
    vi.setSystemTime(start + DAY_MS);
    await expect(check()).resolves.toBe("entry");
    const session = surveySession(sdk.id, "entry");
    expect(session.open()).toBe(true);
    session.close(1);
    session.close();
    expect(sdk.sent.map((item) => item.event)).toStrictEqual(["survey shown", "survey sent"]);
    expect(sdk.sent[1]?.properties).toMatchObject({
        $survey_completed: true,
        $survey_id: SURVEYS.entry.id,
        [`$survey_response_${SURVEYS.entry.questionId}`]: "Entering the amount",
    });
    await expect(check()).resolves.toBeNull();
    vi.setSystemTime(start + DAY_MS + QUIET_MS);
    await expect(check()).resolves.toBe("automatic");
    surveySession(sdk.id, "automatic").close();
    expect(sdk.sent.map((item) => item.event)).toStrictEqual(["survey shown", "survey sent", "survey dismissed"]);
    vi.setSystemTime(start + DAY_MS + 2 * QUIET_MS);
    await expect(check()).resolves.toBeNull();
});

test.each(["withdrawal", "logout", "lost eligibility"])("does not send an answer after %s", (reason) => {
    const session = surveySession(sdk.id, "entry");
    session.open();
    sdk.allowed = reason !== "withdrawal";
    sdk.targeted = reason !== "lost eligibility";
    sdk.id = reason === "logout" ? "other" : sdk.id;
    session.close(3);
    expect(sdk.sent.map((item) => item.event)).toStrictEqual(["survey shown"]);
});

test("does not turn an attempt while opted out into a survey after a later grant", async () => {
    sdk.allowed = false;
    rememberAttempt("entry");
    prepareShortcut();
    sdk.allowed = true;
    await complete();
    expect(sdk.sent.map((item) => item.event)).toStrictEqual(["onboarding_completed"]);
    vi.setSystemTime(start + DAY_MS);
    await expect(check()).resolves.toBeNull();
});

test("drops an invitation if identity changes during the API request", async () => {
    rememberAttempt("entry");
    await check();
    vi.setSystemTime(start + DAY_MS);
    vi.stubGlobal("fetch", async () => {
        sdk.id = "other";
        return Response.json({ surveys: [definition("entry")] });
    });
    await expect(check()).resolves.toBeNull();
    expect(sdk.id).toBe("other");
});
