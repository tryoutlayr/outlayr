import { t } from "intlayer";
import type { Dictionary } from "intlayer";

const update = {
    content: {
        "update.failed": t({
            en: "The update did not install. Try again.",
            de: "Das Update wurde nicht installiert. Versuch es noch mal.",
            es: "La actualización no se instaló. Inténtalo de nuevo.",
            fr: "La mise à jour ne s'est pas installée. Réessayez.",
            pt: "A atualização não foi instalada. Tente de novo.",
        }),
        "update.later": t({
            en: "Later",
            de: "Später",
            es: "Después",
            fr: "Plus tard",
            pt: "Depois",
        }),
        "update.meta": t({
            en: "Update · {version} · {date}",
            de: "Update · {version} · {date}",
            es: "Actualización · {version} · {date}",
            fr: "Mise à jour · {version} · {date}",
            pt: "Atualização · {version} · {date}",
        }),
        "update.now": t({
            en: "Update now",
            de: "Jetzt aktualisieren",
            es: "Actualizar ahora",
            fr: "Mettre à jour",
            pt: "Atualizar agora",
        }),
        "update.required.body": t({
            en: "This version can no longer sync. Your entries are safe on this phone and sync once you update.",
            de: "Diese Version kann nicht mehr synchronisieren. Deine Einträge sind auf diesem Handy sicher und werden nach dem Update synchronisiert.",
            es: "Esta versión ya no puede sincronizar. Tus registros están a salvo en este teléfono y se sincronizan cuando actualices.",
            "es-ES":
                "Esta versión ya no puede sincronizar. Tus registros están a salvo en este móvil y se sincronizan cuando actualices.",
            fr: "Cette version ne peut plus synchroniser. Vos opérations sont en sécurité sur ce téléphone et se synchroniseront après la mise à jour.",
            pt: "Esta versão não sincroniza mais. Seus lançamentos estão seguros neste celular e sincronizam quando você atualizar.",
            "pt-PT":
                "Esta versão já não sincroniza. Os seus registos estão seguros neste telemóvel e sincronizam quando atualizar.",
        }),
        "update.required.body.tablet": t({
            en: "This version can no longer sync. Your entries are safe on this device and sync once you update.",
            de: "Diese Version kann nicht mehr synchronisieren. Deine Einträge sind auf diesem Gerät sicher und werden nach dem Update synchronisiert.",
            es: "Esta versión ya no puede sincronizar. Tus registros están a salvo en este dispositivo y se sincronizan cuando actualices.",
            fr: "Cette version ne peut plus synchroniser. Vos opérations sont en sécurité sur cet appareil et se synchroniseront après la mise à jour.",
            pt: "Esta versão não sincroniza mais. Seus lançamentos estão seguros neste dispositivo e sincronizam quando você atualizar.",
            "pt-PT":
                "Esta versão já não sincroniza. Os seus registos estão seguros neste dispositivo e sincronizam quando atualizar.",
        }),
        "update.required.open": t({
            en: "Open App Store",
            de: "App Store öffnen",
            es: "Abrir App Store",
            fr: "Ouvrir l'App Store",
            pt: "Abrir a App Store",
        }),
        "update.required.open.android": t({
            en: "Open Google Play",
            de: "Google Play öffnen",
            es: "Abrir Google Play",
            fr: "Ouvrir Google Play",
            pt: "Abrir o Google Play",
        }),
        "update.required.title": t({
            en: "Update Outlayr",
            de: "Outlayr aktualisieren",
            es: "Actualiza Outlayr",
            fr: "Mettez à jour Outlayr",
            pt: "Atualize o Outlayr",
        }),
        "update.required.version": t({
            en: "{current} · needs {minimum}",
            de: "{current} · benötigt {minimum}",
            es: "{current} · requiere {minimum}",
            fr: "{current} · requiert {minimum}",
            pt: "{current} · requer {minimum}",
        }),
        "update.title": t({
            en: "What's new",
            de: "Neuigkeiten",
            es: "Novedades",
            fr: "Nouveautés",
            pt: "Novidades",
        }),
        "update.updating": t({
            en: "Updating, the app restarts when it is done",
            de: "Aktualisierung läuft, die App startet danach neu",
            es: "Actualizando, la app se reinicia al terminar",
            fr: "Mise à jour en cours, l'app redémarrera à la fin",
            pt: "Atualizando, o app reinicia ao terminar",
            "pt-PT": "A atualizar, a app reinicia ao terminar",
        }),
    },
    key: "update" as const,
} satisfies Dictionary;

export default update;
