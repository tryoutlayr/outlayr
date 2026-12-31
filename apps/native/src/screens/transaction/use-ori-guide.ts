import { Platform } from "react-native";

import { useRevenueCat } from "@/contexts/revenuecat-context";
import { readGuide } from "@/domain/ori-guide";
import type { GuideAnswer, GuideContext } from "@/domain/ori-guide";
import { useBankEntry } from "@/hooks/use-bank-overview";
import { useCanExchange } from "@/hooks/use-can-exchange";
import type { Guide } from "@/lib/cloud-ai";
import { TRIGGERS_IN_SHORTCUTS } from "@/lib/wallet-shortcut";

const ANDROID = Platform.OS === "android";
/** Android reads them in its Google Wallet row, so only the iPhone has a second one. */
const BANK_ALERTS = !ANDROID && TRIGGERS_IN_SHORTCUTS;

/** Reads the steps for what they asked how to do, with the labels this person sees. */
export function useOriGuide(accounts: GuideContext["accounts"]): (guide: Guide) => GuideAnswer | null {
    const banks = useBankEntry().shown;
    const canExchange = useCanExchange();
    const pro = useRevenueCat().kind === "pro";
    return (guide) =>
        readGuide(guide, { accounts, android: ANDROID, bankAlerts: BANK_ALERTS, banks, canExchange, pro });
}
