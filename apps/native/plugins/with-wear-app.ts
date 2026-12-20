import { withGradleProperties, withSettingsGradle } from "expo/config-plugins";
import type { ConfigPlugin } from "expo/config-plugins";

const WEAR = `
include ':wear'
project(':wear').projectDir = new File(rootDir, '../targets/wear')
`;

const withWearApp: ConfigPlugin = (config) => {
    const applicationId = config.android?.package;
    if (!applicationId || !config.version) {
        throw new Error("Wear requires an Android package and version");
    }
    const properties = {
        "wear.applicationId": applicationId,
        // Play requires distinct version codes for the phone and watch under one package.
        "wear.versionCode": String((config.android?.versionCode ?? 1) + 100_000_000),
        "wear.versionName": config.version,
    };
    withSettingsGradle(config, (settings) => {
        if (!settings.modResults.contents.includes("include ':wear'")) {
            settings.modResults.contents += WEAR;
        }
        return settings;
    });
    return withGradleProperties(config, (gradle) => {
        gradle.modResults = gradle.modResults.filter((item) => item.type !== "property" || !(item.key in properties));
        for (const [key, value] of Object.entries(properties)) {
            gradle.modResults.push({ key, type: "property", value });
        }
        return gradle;
    });
};

export default withWearApp;
