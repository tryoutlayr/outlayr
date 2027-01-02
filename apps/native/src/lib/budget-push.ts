import { api } from "@outlayr/backend/convex/_generated/api";
import * as Effect from "effect/Effect";

import { Meta } from "@/data/app-meta-core";
import type { Database } from "@/db/client";
import { runtimeLanguage } from "@/i18n/runtime";

import { cloudMutation } from "./convex";
import { createPushRegistration } from "./push-registration";
import type { PushTarget } from "./push-registration";

export const {
    alertsOn: budgetAlertsOn,
    forget: forgetBudgetPush,
    removalCount: budgetRemovals,
    setAlerts: setBudgetAlerts,
    sync: syncBudgetPush,
    useAlertsOn: useBudgetAlertsOn,
} = createPushRegistration({
    addressKey: "budgetPush",
    claimDevice: (deviceId) => cloudMutation(api.budgetAlerts.claimDevice, { deviceId }),
    clearTarget: (deviceId) => cloudMutation(api.budgetAlerts.clearTarget, { deviceId }),
    deviceKey: "budgetPushDevice",
    name: "Budget",
    offKey: "budgetAlertsOff",
    prepare: Effect.fn("BudgetPush.prepare")(function* prepare(db: Database) {
        // Copy is rendered server side, so a change of either has to reach the target again.
        const language = runtimeLanguage();
        const hideAmounts = yield* Meta.get(db, "hideAmounts");
        return ({ deviceId, environment, token }: PushTarget) => ({
            address: `${environment}:${token}:${language}:${hideAmounts ? "1" : "0"}`,
            setTarget: () =>
                cloudMutation(api.budgetAlerts.setTarget, { deviceId, environment, hideAmounts, language, token }),
        });
    }),
});
