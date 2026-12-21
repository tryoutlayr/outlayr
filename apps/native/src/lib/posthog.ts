import AsyncStorage from "@react-native-async-storage/async-storage";
import PostHog, { PostHogPersistedProperty } from "posthog-react-native";
import type { PostHogCustomStorage, PostHogOptions } from "posthog-react-native";
import { Platform } from "react-native";

import { groupStacklessExceptions } from "@/domain/exception-grouping";
import { scrubQueryParams } from "@/domain/exception-scrub";
import { dropLaunchUrl } from "@/domain/launch-url-scrub";
import { ENV } from "@/env";
import { purchaseListener } from "@/lib/purchase-listener";
import { isTestLab } from "@/lib/test-lab";

const CRASH_STORAGE_PREFIX = "outlayr.crash.";

const crashStorage: PostHogCustomStorage = {
    getItem: (key) => AsyncStorage.getItem(`${CRASH_STORAGE_PREFIX}${key}`),
    removeItem: (key) => AsyncStorage.removeItem(`${CRASH_STORAGE_PREFIX}${key}`),
    setItem: (key, value) => AsyncStorage.setItem(`${CRASH_STORAGE_PREFIX}${key}`, value),
};

const options = {
    customAppProperties: (properties) => ({
        ...properties,
        $os_name: Platform.select({ android: "Android", ios: "iOS" }),
    }),
    disableSurveys: true,
    host: ENV.EXPO_PUBLIC_POSTHOG_REGION === "eu" ? "https://eu.i.posthog.com" : "https://us.i.posthog.com",
} satisfies PostHogOptions;

// oxlint-disable-next-line import/no-mutable-exports -- callers need a live binding that stays null until the device choices load.
export let posthog: PostHog | null = null;
// oxlint-disable-next-line import/no-mutable-exports -- the independent crash client waits for the same device read.
export let crashReporter: PostHog | null = null;

let allowAnalytics = false;
let allowCrashes = false;
let launchTarget: string | undefined;

export function researchClient() {
    return allowAnalytics && posthog && !posthog.optedOut ? posthog : null;
}

export function captureAppLink(target: string, initial: boolean) {
    if (posthog === null && initial) {
        launchTarget = target;
    } else if (allowAnalytics) {
        posthog?.capture("app_link_opened", { cold_start: initial, target });
    }
}

export function flushLaunchLink() {
    if (allowAnalytics && launchTarget !== undefined) {
        captureAppLink(launchTarget, true);
        launchTarget = undefined;
    }
}

const scrubbers = [scrubQueryParams, groupStacklessExceptions, dropLaunchUrl];

// Persisted SDK grants override defaultOptIn, including during automatic launch events.
export function startPostHog(share: boolean, crash: boolean) {
    allowAnalytics = share;
    allowCrashes = crash;
    if (!share) {
        launchTarget = undefined;
    }
    const token = ENV.EXPO_PUBLIC_POSTHOG_PROJECT_TOKEN;
    // Play's pre-launch robots tap through onboarding and would count as real installs and crashes.
    if (__DEV__ || isTestLab || !token || posthog !== null) {
        return;
    }
    posthog = new PostHog(token, {
        ...options,
        before_send: [(event) => (allowAnalytics ? event : null), ...scrubbers],
        defaultOptIn: share,
    });
    const reporter = new PostHog(token, {
        ...options,
        before_send: [(event) => (allowCrashes ? event : null), ...scrubbers],
        captureAppLifecycleEvents: false,
        customStorage: crashStorage,
        defaultOptIn: crash,
        disableGeoip: true,
        disableRemoteFeatureFlags: true,
        errorTracking: {
            autocapture: { uncaughtExceptions: true, unhandledRejections: true },
            exceptionSteps: { enabled: false },
        },
        personProfiles: "never",
        setDefaultPersonProperties: false,
    });
    crashReporter = reporter;
    void reporter.ready().then(() => {
        reporter.reset([PostHogPersistedProperty.OptedOut]);
    });
    if (purchaseListener) {
        posthog.setPersonProperties({ autolog_enabled: purchaseListener.apps().length > 0 });
    }
}

// A bare reset() also clears the stored opt-out, so analytics would restart for someone who turned them off.
export function resetAnalyticsIdentity(): void {
    posthog?.reset([
        PostHogPersistedProperty.InstalledAppBuild,
        PostHogPersistedProperty.InstalledAppVersion,
        PostHogPersistedProperty.DeviceId,
        PostHogPersistedProperty.OptedOut,
    ]);
}
