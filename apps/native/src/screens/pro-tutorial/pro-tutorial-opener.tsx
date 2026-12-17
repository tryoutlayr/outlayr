import { useRouter, useSegments } from "expo-router";

import { useMeta } from "@/data/app-meta";
import type { Database } from "@/db/client";
import { useShortOnboarding } from "@/hooks/use-onboarding-arm";
import { useWhen } from "@/lib/lifecycle";

export function ProTutorialOpener({ db, ready }: { db: Database; ready: boolean }) {
    const router = useRouter();
    const segments = useSegments();
    const due = useMeta(db, "proTutorialDue");
    const shortArm = useShortOnboarding();
    const open = due && shortArm && ready && segments[0] === "(tabs)";

    // Pushing leaves the tabs, so this fires once per arrival; a push UIKit dropped retries on the next one.
    useWhen(open, () => {
        router.push("/pro-tutorial");
        return undefined;
    });

    return null;
}
