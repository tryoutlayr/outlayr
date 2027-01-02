import { t } from "intlayer";
import type { Dictionary } from "intlayer";

const settingsAccountPanel = {
    content: {
        "settings.panel.notOnAccount": t({
            en: "Not on an account",
            de: "Mit keinem Konto verknüpft",
            es: "Sin cuenta vinculada",
            fr: "Sans compte associé",
            pt: "Sem conta vinculada",
            "pt-PT": "Sem conta associada",
        }),
        "settings.panel.plan": t({
            en: "Plan",
            de: "Plan",
            es: "Plan",
            fr: "Formule",
            pt: "Plano",
        }),
        "settings.panel.signedOutDetail": t({
            en: "Ledger lives on this phone",
            de: "Deine Einträge liegen auf diesem Handy",
            es: "Tu registro vive en este dispositivo",
            fr: "Le journal reste sur ce téléphone",
            pt: "Seus lançamentos ficam neste celular",
            "pt-PT": "Os seus registos ficam neste telemóvel",
        }),
        "settings.panel.signedOutDetail.tablet": t({
            en: "Ledger lives on this device",
            de: "Deine Einträge liegen auf diesem Gerät",
            es: "Tu registro vive en este dispositivo",
            fr: "Le journal reste sur cet appareil",
            pt: "Seus lançamentos ficam neste dispositivo",
            "pt-PT": "Os seus registos ficam neste dispositivo",
        }),
        "settings.panel.signInToSync": t({
            en: "Sign in to sync",
            de: "Zum Synchronisieren anmelden",
            es: "Inicia sesión para sincronizar",
            fr: "Connectez-vous pour synchroniser",
            pt: "Entre para sincronizar",
            "pt-PT": "Inicie sessão para sincronizar",
        }),
    },
    key: "settings-account-panel" as const,
} satisfies Dictionary;

export default settingsAccountPanel;
