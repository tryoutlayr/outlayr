import { useAccessibilityTextSize } from "@/hooks/use-accessibility-text-size";

/** Whether the stage's body scrolls with the sentence, leaving only its button pinned. */
export function useStageInline(): boolean {
    return useAccessibilityTextSize();
}
