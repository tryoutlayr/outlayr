import { useDatabase } from "@/contexts/local-data-context";
import { useAiConsent } from "@/data/settings";

import { useAiGate } from "./use-ai-gate";
import { useCapturePool } from "./use-capture-pool";

export function useVoiceAvailability() {
    const gate = useAiGate();
    const { full } = useCapturePool();
    return gate === "restoring" ? null : gate === "signed-in" && !full;
}

export function useOriAvailability() {
    const allowed = useAiConsent(useDatabase()) === "allowed";
    const voice = useVoiceAvailability();
    return voice === null ? null : voice && allowed;
}
