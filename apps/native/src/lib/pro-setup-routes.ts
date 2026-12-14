import type { Href } from "expo-router";

import type { ProSetupStep } from "@/domain/pro-setup";

export const PRO_SETUP_ROUTE = {
    accounts: "/accounts/create",
    autolog: "/settings/integrations/wallet",
    bank: "/settings/integrations/banks",
    profiles: "/profiles/new",
    sync: "/settings/sync",
} as const satisfies Record<ProSetupStep, Href>;
