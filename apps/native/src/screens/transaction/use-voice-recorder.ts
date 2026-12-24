import { useGlobalCurrency } from "@/data/app-meta";
import type { Database } from "@/db/client";
import { resolveVoiceDraft } from "@/domain/voice-entry";
import { useCapturePool } from "@/hooks/use-capture-pool";
import { useRegionCode } from "@/hooks/use-region-code";
import { useVoiceEntry } from "@/hooks/use-voice-entry";
import { useLanguage } from "@/i18n/context";
import { languageSubtag } from "@/i18n/languages";

import { usePromptLedger } from "./use-prompt-ledger";
import { useResolvedPhase } from "./use-resolved-phase";

export function useVoiceRecorder(db: Database, onboarding: boolean) {
    const { language } = useLanguage();
    const currency = useGlobalCurrency(db);
    const { accounts, bounded, context, live } = usePromptLedger(db, currency);
    const request = {
        accounts: bounded.accounts,
        categoryTree: bounded.categoryTree,
        currency,
        language,
    };

    const pool = useCapturePool();
    const regionCode = useRegionCode();
    const recording = useVoiceEntry({
        context,
        language: languageSubtag(language),
        // A full pool already reports a failed phase. Onboarding has no ledger paywall route.
        pool: onboarding ? { ...pool, openPaywall: () => undefined } : pool,
        regionCode,
        request,
        zone: context.zone,
    });
    const { phase } = recording;
    const proposal = useResolvedPhase(phase, (next) =>
        next.kind === "review" ? resolveVoiceDraft({ ...next.context, draft: next.draft, now: new Date() }) : null
    );

    return { accounts, context, currency, live, proposal, recording };
}
