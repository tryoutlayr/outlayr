import { useRouter } from "expo-router";

import { useOriAtlas } from "@/components/voice/ori-atlas";
import { useDatabase } from "@/contexts/local-data-context";
import { useAiConsent } from "@/data/settings";
import { ORI_FROM_ADD } from "@/domain/ori-open";

import { useAiGate } from "./use-ai-gate";
import { useCapturePool } from "./use-capture-pool";

/** Null while Ori could not help yet: signed out, not allowed, or out of captures. The + opens its menu then. */
export function useOpenOri(): (() => void) | null {
    const router = useRouter();
    const db = useDatabase();
    const allowed = useAiConsent(db) === "allowed";
    const signedIn = useAiGate() === "signed-in";
    const { full } = useCapturePool();
    // Read while the button is on screen, so she is there to come out of it.
    useOriAtlas();
    return allowed && signedIn && !full ? () => router.push(ORI_FROM_ADD) : null;
}
