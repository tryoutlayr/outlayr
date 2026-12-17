import { useRouter, useSegments } from "expo-router";

import { useMeta } from "@/data/app-meta";
import type { Database } from "@/db/client";
import { useShortOnboarding } from "@/hooks/use-onboarding-arm";
import { useWhen } from "@/lib/lifecycle";

let opened = false;

export function ProTutorialOpener({ db, ready }: { db: Database; ready: boolean }) {
    const router = useRouter();
    const segments = useSegments();
    const due = useMeta(db, "proTutorialDue");
    const shortArm = useShortOnboarding();
    const open = due && shortArm && ready && segments[0] === "(tabs)";

    useWhen(open, () => {
        if (opened) {
            return;
        }
        opened = true;
        router.push("/pro-tutorial");
    });

    return null;
}
