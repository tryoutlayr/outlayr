import type PostHog from "posthog-react-native";

/** iOS has no install referrer; App Store Connect counts installs per campaign link instead. */
export const sendInstallCampaign = (_client: PostHog): void => undefined;
