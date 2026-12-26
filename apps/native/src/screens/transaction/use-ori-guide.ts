import { Platform } from "react-native";

import { readGuide } from "@/domain/ori-guide";
import type { GuideContext } from "@/domain/ori-guide";
import { useBankEntry } from "@/hooks/use-bank-overview";
import { useCanExchange } from "@/hooks/use-can-exchange";
import type { VoicePhase } from "@/hooks/use-voice-entry";
import { TRIGGERS_IN_SHORTCUTS } from "@/lib/wallet-shortcut";

const ANDROID = Platform.OS === "android";
/** Android reads them in its Google Wallet row, so only the iPhone has a second one. */
const BANK_ALERTS = !ANDROID && TRIGGERS_IN_SHORTCUTS;

/** The steps for what they asked how to do, with the labels this person sees. */
export function useOriGuide(phase: VoicePhase, accounts: GuideContext["accounts"]) {
    const banks = useBankEntry().shown;
    const canExchange = useCanExchange();
    return phase.kind === "missed" && phase.guide !== null
        ? readGuide(phase.guide, { accounts, android: ANDROID, bankAlerts: BANK_ALERTS, banks, canExchange })
        : null;
}
