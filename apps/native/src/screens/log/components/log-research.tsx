import { useIsFocused, useRouter } from "expo-router";
import { useState } from "react";

import { ResearchPrompt } from "@/components/research-prompt";
import { useMeta } from "@/data/app-meta";
import type { Database } from "@/db/client";
import type { ResearchSurvey } from "@/domain/research";
import { useAuthSession } from "@/lib/auth-session";
import { useOnMount } from "@/lib/lifecycle";
import { usePendingInviteLink } from "@/lib/pending-invite-link";
import { researchClient } from "@/lib/posthog";
import { nextSurvey, surveySession, takeShortcut } from "@/lib/research";
import { useTour } from "@/tour/tour-context";

function useResearchIdentity(db: Database) {
    const focused = useIsFocused();
    const { accountId, gate } = useAuthSession();
    const { active, blocked, requested, seen } = useTour();
    const invited = usePendingInviteLink() !== null;
    const enabled = useMeta(db, "shareAnalytics");
    const complete = useMeta(db, "onboardingComplete");
    const reviewing = useMeta(db, "reviewPending");
    const waitingForTour = requested && !seen?.has("log");
    if (!focused || !enabled || !complete || reviewing || invited || blocked || active || waitingForTour) {
        return null;
    }
    const client = researchClient();
    const id = accountId ?? (gate === "signed-out" ? client?.getAnonymousId() : null);
    return id && id === client?.getDistinctId() ? id : null;
}

function Shortcut({ id }: { id: string }) {
    const router = useRouter();
    const [show, setShow] = useState(false);
    useOnMount(() => {
        if (takeShortcut(id)) {
            setShow(true);
        }
        return undefined;
    });
    return show ? (
        <ResearchPrompt
            kind="shortcut"
            onClose={() => setShow(false)}
            onAdd={() => {
                setShow(false);
                router.push("/transactions/create");
            }}
        />
    ) : null;
}

export function LogShortcut({ db }: { db: Database }) {
    const id = useResearchIdentity(db);
    return id ? <Shortcut key={id} id={id} /> : null;
}

function Invitation({ id, kind }: { id: string; kind: ResearchSurvey }) {
    const [session] = useState(() => surveySession(id, kind));
    const [stage, setStage] = useState<"invite" | "open" | "closed">("invite");
    function finish(index?: number) {
        setStage("closed");
        session.close(index);
    }
    return stage === "closed" ? null : (
        <ResearchPrompt
            kind={kind}
            open={stage === "open"}
            onOpen={() => setStage(session.open() ? "open" : "closed")}
            onClose={() => finish()}
            onAnswer={finish}
        />
    );
}

function SurveyCheck({ id }: { id: string }) {
    const [kind, setKind] = useState<ResearchSurvey | null>(null);
    useOnMount(() => {
        const controller = new AbortController();
        void nextSurvey(id, controller.signal)
            .then((result) => {
                if (!controller.signal.aborted) {
                    setKind(result);
                }
            })
            .catch(() => undefined);
        return () => controller.abort();
    });
    return kind ? <Invitation id={id} kind={kind} /> : null;
}

export function LogSurvey({ db }: { db: Database }) {
    const id = useResearchIdentity(db);
    const attributionDue = useMeta(db, "heardFromDue");
    return id && !attributionDue ? <SurveyCheck key={id} id={id} /> : null;
}
