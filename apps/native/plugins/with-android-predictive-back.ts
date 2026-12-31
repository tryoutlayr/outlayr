import { AndroidConfig, withAndroidManifest } from "expo/config-plugins";
import type { ConfigPlugin } from "expo/config-plugins";

// Never turn this on for every version: React Native listens for the new Back only from Android 16, so on 13 to 15 Back
// would leave the app from any screen. `modules/tile-transition` holds the value per version.
const withAndroidPredictiveBack: ConfigPlugin = (config) =>
    withAndroidManifest(config, (manifestConfig) => {
        const application = AndroidConfig.Manifest.getMainApplicationOrThrow(manifestConfig.modResults);
        Object.assign(application.$, { "android:enableOnBackInvokedCallback": "@bool/predictive_back" });
        return manifestConfig;
    });

export default withAndroidPredictiveBack;
