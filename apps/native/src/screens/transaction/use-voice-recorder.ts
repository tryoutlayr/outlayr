import { useGlobalCurrency } from "@/data/app-meta";
import type { Database } from "@/db/client";
import { resolveVoiceDraft } from "@/domain/voice-entry";
import { useCapturePool } from "@/hooks/use-capture-pool";
import { useProLocked } from "@/hooks/use-pro-locked";
import { useRegionCode } from "@/hooks/use-region-code";
import { useVoiceEntry } from "@/hooks/use-voice-entry";
import type { OriChatPort } from "@/hooks/use-voice-entry";
import { useLanguage } from "@/i18n/context";
import { languageSubtag } from "@/i18n/languages";

import { usePromptLedger } from "./use-prompt-ledger";
import { useResolvedPhase } from "./use-resolved-phase";

export function useVoiceRecorder(
    db: Database,
    {
        chat,
        dictate = false,
        onboarding = false,
        waits = false,
    }: {
        /** The chat that takes the words, which then answers them itself. */
        chat?: OriChatPort;
        dictate?: boolean;
        onboarding?: boolean;
        waits?: boolean;
    } = {}
) {
    const { language } = useLanguage();
    const currency = useGlobalCurrency(db);
    const { accounts, categories, bounded, context, live } = usePromptLedger(db, currency);
    const request = {
        ...(dictate && { dictate }),
        accounts: bounded.accounts,
        categoryTree: bounded.categoryTree,
        currency,
        language,
    };

    const pool = useCapturePool();
    const regionCode = useRegionCode();
    const recording = useVoiceEntry({
        chat,
        context,
        language: languageSubtag(language),
        // A full pool already reports a failed phase. Onboarding has no ledger paywall route.
        pool: onboarding ? { ...pool, openPaywall: () => undefined } : pool,
        regionCode,
        request,
        waits,
        zone: context.zone,
    });
    const { phase } = recording;
    const proposal = useResolvedPhase(phase, (next) =>
        !dictate && next.kind === "review"
            ? resolveVoiceDraft({ ...next.context, draft: next.draft, now: new Date() })
            : null
    );
    const locked = useProLocked();

    return { accounts, categories, context, currency, live, locked, proposal, recording, request };
}
