import type { VoiceFailure } from "@/hooks/use-voice-entry";
import type { TranslatableKey } from "@/i18n/catalog";

export const FAILURE_KEY = {
    cameraDenied: "receipt.failed.denied",
    denied: "voice.failed.denied",
    noCamera: "receipt.failed.noCamera",
    notConfigured: "voice.failed.notConfigured",
    notEntitled: "voice.failed.notEntitled",
    offline: "voice.failed.offline",
    provider: "voice.failed.provider",
    rateLimited: "voice.failed.rateLimited",
    silent: "voice.failed.silent",
    timeout: "voice.failed.timeout",
    unauthenticated: "voice.failed.unauthenticated",
    unclear: "voice.failed.unclear",
    unreadable: "receipt.failed.unreadable",
} as const satisfies Record<VoiceFailure, TranslatableKey>;
