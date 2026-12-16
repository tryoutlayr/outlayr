import { lazy, Suspense } from "react";
import type { ComponentProps } from "react";

const LazyVoiceSheet = lazy(() => import("./voice-sheet").then((module) => ({ default: module.VoiceSheet })));

export function VoiceSheet(props: ComponentProps<(typeof import("./voice-sheet"))["VoiceSheet"]>) {
    return (
        <Suspense fallback={null}>
            <LazyVoiceSheet {...props} />
        </Suspense>
    );
}
