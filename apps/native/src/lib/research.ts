import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Schema from "effect/Schema";

import { newId } from "@/domain/ids";
import {
    DAY_MS,
    EXPERIMENT,
    isSurvey,
    matchesSurvey,
    QUIET_MS,
    RESEARCH_CHOICES,
    SURVEYS,
    surveyDue,
} from "@/domain/research";
import type { ResearchSurvey } from "@/domain/research";
import { researchClient } from "@/lib/posthog";
import type { posthog } from "@/lib/posthog";

type Client = NonNullable<typeof posthog>;

const LAST = "outlayr.research.last";
const KINDS = ["entry", "automatic"] as const;
const seenKey = (kind: ResearchSurvey) => `outlayr.research.seen.${SURVEYS[kind].id}`;
const triggerKey = (client: Client, kind: ResearchSurvey) => `outlayr.research.${client.getAnonymousId()}.${kind}`;

export function rememberAttempt(kind: ResearchSurvey) {
    const client = researchClient();
    if (!client) {
        return;
    }
    const key = triggerKey(client, kind);
    void AsyncStorage.getItem(key)
        .then((stored) => {
            if (!stored && researchClient() === client && key === triggerKey(client, kind)) {
                return AsyncStorage.setItem(key, String(Date.now()));
            }
        })
        .catch(() => undefined);
}

let prepared: { id: string; ready: boolean } | undefined;
let shortcut: { id: string; until: number } | undefined;

// Never hold completion open for a flag request or enroll on a stale cached variant.
export function prepareShortcut() {
    const client = researchClient();
    if (!client) {
        return;
    }
    const candidate = { id: client.getDistinctId(), ready: false };
    prepared = candidate;
    void client
        .reloadFeatureFlagsAsync()
        .then(({ errorsLoading }) => {
            candidate.ready = !errorsLoading;
        })
        .catch(() => undefined);
}

let quietUntil = 0;

function startQuietPeriod(now: number) {
    quietUntil = now + QUIET_MS;
    return AsyncStorage.setItem(LAST, String(now));
}

export function enrollShortcut() {
    const candidate = prepared;
    prepared = undefined;
    const client = researchClient();
    if (!client || !candidate?.ready || candidate.id !== client.getDistinctId()) {
        return;
    }
    const variant = client.getFeatureFlag(EXPERIMENT, { sendFeatureFlagEvent: false });
    if (variant !== "test" && variant !== "control") {
        return;
    }
    const now = Date.now();
    void startQuietPeriod(now).catch(() => undefined);
    client.getFeatureFlag(EXPERIMENT, { sendFeatureFlagEvent: true });
    if (variant === "test") {
        shortcut = { id: candidate.id, until: now + DAY_MS };
    }
}

export function takeShortcut(id: string) {
    const client = researchClient();
    if (shortcut?.id !== id || Date.now() >= shortcut.until || client?.getDistinctId() !== id) {
        return false;
    }
    shortcut = undefined;
    client.capture("research_shortcut_rendered");
    return true;
}

const isResponse = Schema.is(Schema.Struct({ surveys: Schema.Array(Schema.Unknown) }));

function targeted(client: Client, kind: ResearchSurvey) {
    return client.getFeatureFlag(SURVEYS[kind].flag, { sendFeatureFlagEvent: false }) === true;
}

// The Log remounts this check on every tab visit, including when server targeting excludes the user.
let lastCheck: { id: string; until: number } | undefined;

export async function nextSurvey(id: string, signal: AbortSignal) {
    const client = researchClient();
    const valid = () => !signal.aborted && researchClient()?.getDistinctId() === id && Date.now() >= quietUntil;
    if (!client || !valid()) {
        return null;
    }
    const last = await AsyncStorage.getItem(LAST);
    if (last && !(Date.now() >= Number(last) + QUIET_MS)) {
        return null;
    }
    const due = await Promise.all(
        KINDS.map(async (kind) => {
            const attempt = await AsyncStorage.getItem(triggerKey(client, kind));
            return surveyDue(Number(attempt), Date.now()) && !(await AsyncStorage.getItem(seenKey(kind))) ? kind : null;
        })
    );
    if (!due.some(Boolean) || !valid() || (lastCheck?.id === id && Date.now() < lastCheck.until)) {
        return null;
    }
    lastCheck = { id, until: Date.now() + DAY_MS / 2 };
    const flags = await client.reloadFeatureFlagsAsync();
    if (flags.errorsLoading || !valid() || !due.some((kind) => kind && targeted(client, kind))) {
        return null;
    }
    const response = await fetch(`${client.host}/api/surveys/?token=${client.projectToken}`, {
        credentials: "omit",
        signal,
    });
    const payload: unknown = response.ok ? await response.json() : null;
    if (!valid() || !isResponse(payload)) {
        return null;
    }
    for (const kind of due) {
        if (
            kind &&
            targeted(client, kind) &&
            payload.surveys.some((value) => isSurvey(value) && matchesSurvey(kind, value, Date.now()))
        ) {
            return kind;
        }
    }
    return null;
}

export function surveySession(id: string, kind: ResearchSurvey) {
    const survey = SURVEYS[kind];
    const props = { $survey_id: survey.id, $survey_iteration: 0 };
    let opened = false;
    let closed = false;
    function eligible() {
        const client = researchClient();
        return !closed && client && client.getDistinctId() === id && targeted(client, kind) ? client : null;
    }
    function remember(now: number) {
        void Promise.all([startQuietPeriod(now), AsyncStorage.setItem(seenKey(kind), "1")]).catch(() => undefined);
        return { $survey_last_seen_date: new Date(now).toISOString() };
    }
    return {
        open() {
            const client = eligible();
            if (!client || opened) {
                return false;
            }
            opened = true;
            client.capture("survey shown", { ...props, $set: remember(Date.now()) });
            return true;
        },
        close(index?: number) {
            const client = eligible();
            closed = true;
            if (!client) {
                return;
            }
            if (index === undefined) {
                const dismissed = { [`$survey_dismissed/${survey.id}`]: true };
                client.capture("survey dismissed", {
                    ...props,
                    $set: opened ? dismissed : { ...dismissed, ...remember(Date.now()) },
                });
                return;
            }
            const response = RESEARCH_CHOICES[kind][index]?.choice;
            if (opened && response) {
                client.capture("survey sent", {
                    ...props,
                    $survey_submission_id: newId(),
                    $survey_completed: true,
                    $survey_questions: [{ id: survey.questionId, question: survey.question, response }],
                    [`$survey_response_${survey.questionId}`]: response,
                    $set: { [`$survey_responded/${survey.id}`]: true },
                });
            }
        },
    };
}
