import { t } from "intlayer";
import type { Dictionary } from "intlayer";

const paywallReceipt = {
    content: {
        "paywallReceipt.autolog": t({
            en: "Auto-log",
            de: "Automatisch erfassen",
            es: "Registro automático",
            fr: "Saisie auto",
            pt: "Registro automático",
            "pt-PT": "Registo automático",
        }),
        "paywallReceipt.header": t({
            en: "Outlayr Pro",
            de: "Outlayr Pro",
            es: "Outlayr Pro",
            fr: "Outlayr Pro",
            pt: "Outlayr Pro",
            "pt-PT": "Outlayr Pro",
        }),
        "paywallReceipt.title": t({
            en: "Your plan, no limits",
            de: "Dein Plan, ohne Grenzen",
            es: "Tu plan, sin límites",
            fr: "Votre plan, sans limites",
            pt: "Seu plano, sem limites",
            "pt-PT": "O seu plano, sem limites",
        }),
        "paywallReceipt.unlimited": t({
            en: "Unlimited",
            de: "Unbegrenzt",
            es: "Sin límite",
            fr: "Illimité",
            pt: "Sem limite",
            "pt-PT": "Sem limite",
        }),
        "paywallReceipt.voice": t({
            en: "Voice and receipts",
            de: "Stimme und Belege",
            es: "Voz y recibos",
            fr: "Voix et reçus",
            pt: "Voz e recibos",
            "pt-PT": "Voz e talões",
        }),
    },
    key: "paywall-receipt" as const,
} satisfies Dictionary;

export default paywallReceipt;
