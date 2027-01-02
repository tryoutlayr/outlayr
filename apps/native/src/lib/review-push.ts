import { api } from "@outlayr/backend/convex/_generated/api";
import * as Effect from "effect/Effect";

import { cloudMutation, cloudQuery } from "./convex";
import { createPushRegistration } from "./push-registration";
import type { PushTarget } from "./push-registration";

export const {
    alertsOn: reviewAlertsOn,
    forget: forgetReviewPush,
    removalCount: reviewRemovals,
    setAlerts: setReviewAlerts,
    sync: syncReviewPush,
    useAlertsOn: useReviewAlertsOn,
} = createPushRegistration({
    addressKey: "reviewPush",
    claimDevice: (deviceId) => cloudMutation(api.reviewPush.claimDevice, { deviceId }),
    clearTarget: (deviceId) => cloudMutation(api.reviewPush.clearTarget, { deviceId }),
    deviceKey: "reviewPushDevice",
    name: "Review",
    offKey: "reviewAlertsOff",
    prepare: Effect.fn("ReviewPush.prepare")(function* prepare() {
        // A failed read can't tell a linked bank from none. Clearing here would unregister on every outage.
        const overview = yield* cloudQuery(api.banking.overviewV2, {}).pipe(Effect.orElseSucceed(() => null));
        if (overview === null) {
            return null;
        }
        if (overview.accounts.length === 0) {
            return "clear" as const;
        }
        return ({ deviceId, environment, token }: PushTarget) => ({
            address: `${environment}:${token}`,
            setTarget: () => cloudMutation(api.reviewPush.setTarget, { deviceId, environment, token }),
        });
    }),
});
