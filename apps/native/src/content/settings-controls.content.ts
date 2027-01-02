import { t } from "intlayer";
import type { Dictionary } from "intlayer";

const settingsControls = {
    content: {
        "settings.controls.credits": t({
            en: "Credits",
            de: "Danksagung",
            es: "Créditos",
            fr: "Crédits",
            pt: "Créditos",
        }),
        "settings.controls.export": t({
            en: "Export",
            de: "Exportieren",
            es: "Exportar",
            fr: "Exporter",
            pt: "Exportar",
        }),
        "settings.controls.import": t({
            en: "Import",
            de: "Importieren",
            es: "Importar",
            fr: "Importer",
            pt: "Importar",
        }),
    },
    key: "settings-controls" as const,
} satisfies Dictionary;

export default settingsControls;
