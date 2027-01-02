import { useAccounts } from "@/data/accounts";
import { useAutologUsage } from "@/data/autolog-cap";
import type { Database } from "@/db/client";
import { limitOfferOf } from "@/domain/paywall-limit";
import type { LimitOffer } from "@/domain/paywall-limit";
import type { PaywallTrigger } from "@/domain/paywall-trigger";
import { useProLocked } from "@/hooks/use-pro-locked";

export function useLimitOffer(db: Database, trigger: typeof PaywallTrigger.Type): LimitOffer | null {
    const accounts = useAccounts(db);
    const locked = useProLocked();
    const { reset, used } = useAutologUsage(db);
    return limitOfferOf({ accounts, capturesUsed: used, locked, reset, trigger });
}
