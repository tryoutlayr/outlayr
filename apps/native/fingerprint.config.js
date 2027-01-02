module.exports = {
    configPluginSourceType: "files",
    extraSources: [
        { filePath: "app-intents", reasons: ["appIntents"], type: "dir" },
        // The plugin copies these into the asset catalog, and the fingerprint hashes only their paths.
        { filePath: "assets/app-icons", reasons: ["alternateAppIcons"], type: "dir" },
        // The watch app's icon and Android's monochrome layer are not among the sources Expo hashes.
        { filePath: "assets/images/app-icon", reasons: ["appIcon"], type: "dir" },
        ...["tab-symbols", "toolbar-symbols", "menu-symbols"].map((dir) => ({
            filePath: `assets/${dir}`,
            reasons: ["nanoIconsSymbolSets"],
            type: "dir",
        })),
    ],
    fileHookTransform: (source, chunk) => {
        if (source.type !== "contents" || source.id !== "expoConfig") {
            return chunk;
        }
        const config = JSON.parse(chunk);
        delete config.extra?.whatsNew;
        delete config.extra?.whatsNewByLanguage;
        return JSON.stringify(config);
    },
};
