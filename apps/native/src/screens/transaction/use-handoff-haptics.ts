import type { HapticEvent } from "@/domain/haptics";
import type { VoicePhase } from "@/hooks/use-voice-entry";
import { useMirror } from "@/lib/lifecycle";
import { useHaptics } from "@/lib/use-haptics";

const HANDOFF_HAPTIC: Partial<Record<VoicePhase["kind"], HapticEvent>> = {
    answered: "light",
    failed: "error",
    listening: "light",
    planned: "light",
    review: "light",
    sending: "selection",
};

export function useHandoffHaptics(kind: VoicePhase["kind"]) {
    const haptics = useHaptics();
    useMirror([kind], () => {
        const cue = HANDOFF_HAPTIC[kind];
        if (cue) {
            haptics(cue);
        }
    });
}
