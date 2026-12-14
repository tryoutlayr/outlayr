import { t } from "intlayer";
import type { Dictionary } from "intlayer";

const policyNotice = {
    content: {
        "policyNotice.accept": t({
            en: "These changes are already in effect. Using Outlayr means you accept them.",
            de: "Diese Änderungen gelten bereits. Wenn du Outlayr weiter nutzt, stimmst du ihnen zu.",
            es: "Estos cambios ya están vigentes. Si sigues usando Outlayr, los aceptas.",
            fr: "Ces changements sont déjà en vigueur. Utiliser Outlayr vaut acceptation de ces changements.",
            pt: "Essas mudanças já estão em vigor. Usar o Outlayr significa aceitá-las.",
            "pt-PT": "Estas alterações já estão em vigor. Usar o Outlayr significa aceitá-las.",
        }),
        "policyNotice.both": t({
            en: "Updates to our Privacy Policy and Terms of Use",
            de: "Änderungen an unserer Datenschutzerklärung und unseren Nutzungsbedingungen",
            es: "Cambios en nuestra Política de privacidad y nuestros Términos de uso",
            fr: "Mise à jour de notre politique de confidentialité et de nos conditions d'utilisation",
            pt: "Mudanças na nossa Política de Privacidade e nos nossos Termos de Uso",
        }),
        "policyNotice.meta": t({
            en: "Updated · {date}",
            de: "Aktualisiert · {date}",
            es: "Actualizado · {date}",
            fr: "Mis à jour · {date}",
            pt: "Atualizado · {date}",
        }),
        "policyNotice.ok": t({
            en: "Got it",
            de: "Verstanden",
            es: "Entendido",
            fr: "Compris",
            pt: "Entendi",
            "pt-PT": "Percebi",
        }),
        "policyNotice.privacy": t({
            en: "Updates to our Privacy Policy",
            de: "Änderungen an unserer Datenschutzerklärung",
            es: "Cambios en nuestra Política de privacidad",
            fr: "Mise à jour de notre politique de confidentialité",
            pt: "Mudanças na nossa Política de Privacidade",
        }),
        "policyNotice.privacyName": t({
            en: "Privacy Policy",
            de: "Datenschutzerklärung",
            es: "Política de privacidad",
            fr: "Politique de confidentialité",
            pt: "Política de Privacidade",
        }),
        "policyNotice.read": t({
            en: "Read the new version",
            de: "Neue Fassung lesen",
            es: "Leer la nueva versión",
            fr: "Lire la nouvelle version",
            pt: "Ler a nova versão",
        }),
        "policyNotice.terms": t({
            en: "Updates to our Terms of Use",
            de: "Änderungen an unseren Nutzungsbedingungen",
            es: "Cambios en nuestros Términos de uso",
            fr: "Mise à jour de nos conditions d'utilisation",
            pt: "Mudanças nos nossos Termos de Uso",
        }),
        "policyNotice.termsName": t({
            en: "Terms of Use",
            de: "Nutzungsbedingungen",
            es: "Términos de uso",
            fr: "Conditions d'utilisation",
            pt: "Termos de Uso",
        }),
    },
    key: "policy-notice" as const,
} satisfies Dictionary;

export default policyNotice;
