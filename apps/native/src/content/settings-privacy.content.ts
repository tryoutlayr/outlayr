import { t } from "intlayer";
import type { Dictionary } from "intlayer";

const settingsPrivacy = {
    content: {
        "settings.privacy.ai": t({
            en: "AI features",
            de: "KI-Funktionen",
            es: "Funciones con IA",
            fr: "Fonctions d'IA",
            pt: "Recursos de IA",
            "pt-PT": "Funcionalidades de IA",
        }),
        "settings.privacy.aiDetail": t({
            en: "To dictate, read receipts and suggest categories.",
            de: "Für Diktate, das Lesen von Belegen und Kategorievorschläge.",
            es: "Para dictar, leer recibos y sugerir categorías.",
            fr: "Pour dicter, lire les tickets et suggérer des catégories.",
            pt: "Para ditar, ler recibos e sugerir categorias.",
            "pt-PT": "Para ditar, ler talões e sugerir categorias.",
        }),
        "settings.privacy.ask": t({
            en: "Ask for {name}",
            de: "{name} verlangen",
            es: "Pedir {name}",
            fr: "Demander {name}",
            pt: "Pedir {name}",
        }),
        "settings.privacy.askFingerprint": t({
            en: "Ask for fingerprint to open",
            de: "Beim Öffnen Fingerabdruck verlangen",
            es: "Pedir huella al abrir",
            fr: "Demander l'empreinte à l'ouverture",
            pt: "Pedir impressão digital ao abrir",
        }),
        "settings.privacy.off": t({
            en: "{name} is off",
            de: "{name} ist aus",
            es: "{name} está desactivado",
            fr: "{name} est désactivé",
            pt: "{name} está desativado",
        }),
        "settings.privacy.offFingerprint": t({
            en: "Fingerprint unlock is off",
            de: "Entsperren per Fingerabdruck ist aus",
            es: "Desbloqueo con huella desactivado",
            fr: "Déverrouillage par empreinte désactivé",
            pt: "Desbloqueio por impressão digital desativado",
        }),
        "settings.privacy.on": t({
            en: "Outlayr asks for {name} when it opens",
            de: "Outlayr verlangt beim Öffnen {name}",
            es: "Outlayr te pide {name} al abrir",
            fr: "Outlayr demande {name} à l'ouverture",
            pt: "O Outlayr pede {name} ao abrir",
        }),
        "settings.privacy.onFingerprint": t({
            en: "Unlock Outlayr with your fingerprint",
            de: "Entsperre Outlayr mit deinem Fingerabdruck",
            es: "Desbloquea Outlayr con tu huella",
            fr: "Déverrouillez Outlayr avec votre empreinte",
            pt: "Desbloqueie o Outlayr com sua impressão digital",
            "pt-PT": "Desbloqueie o Outlayr com a sua impressão digital",
        }),
        "settings.privacy.shares": t({
            en: "What you share",
            de: "Was du teilst",
            es: "Lo que compartes",
            fr: "Ce que vous partagez",
            pt: "O que você compartilha",
            "pt-PT": "O que partilha",
        }),
    },
    key: "settings-privacy" as const,
} satisfies Dictionary;

export default settingsPrivacy;
