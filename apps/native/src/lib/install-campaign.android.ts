import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Effect from "effect/Effect";
import { getInstallReferrerAsync } from "expo-application";

import { installCampaign } from "@/domain/install-campaign";
import type { sendInstallCampaign as iosSendInstallCampaign } from "@/lib/install-campaign";

const SENT_KEY = "outlayr.install-campaign.sent";

/**
 * Once per install, the ad or link that led to it becomes a person property, so it follows the user into sign-in.
 * A failed read is retried on the next launch; devices without Play services never get past it.
 */
export const sendInstallCampaign: typeof iosSendInstallCampaign = (client) => {
    const send = Effect.gen(function* send() {
        if ((yield* Effect.tryPromise(() => AsyncStorage.getItem(SENT_KEY))) !== null) {
            return;
        }
        const campaign = installCampaign(yield* Effect.tryPromise(() => getInstallReferrerAsync()));
        // A bare $set event: setPersonProperties would also cache the tags for every feature flag request.
        if (campaign !== null) {
            client.capture("$set", { $set_once: campaign }, { options: { process_person_profile: true } });
        }
        yield* Effect.tryPromise(() => AsyncStorage.setItem(SENT_KEY, "1"));
    });
    Effect.runFork(Effect.ignore(send));
};
