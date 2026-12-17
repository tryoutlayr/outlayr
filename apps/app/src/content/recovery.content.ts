import { insert, t } from "intlayer";
import type { Dictionary } from "intlayer";

const recovery = {
    content: {
        billing: t({
            en: "The billing service",
            de: "Der Abrechnungsdienst",
            es: "El servicio de facturación",
            "es-ES": "El servicio de facturación",
            fr: "Le service de facturation",
            pt: "O serviço de cobrança",
            "pt-PT": "O serviço de faturação",
            it: "Il servizio di fatturazione",
            nl: "De factureringsservice",
            ja: "決済サービス",
            ko: "결제 서비스",
        }),
        service: t({
            en: "Outlayr",
            de: "Outlayr",
            es: "Outlayr",
            "es-ES": "Outlayr",
            fr: "Outlayr",
            pt: "Outlayr",
            "pt-PT": "Outlayr",
            it: "Outlayr",
            nl: "Outlayr",
            ja: "Outlayr",
            ko: "Outlayr",
        }),
        retry: t({
            en: "Retry",
            de: "Erneut versuchen",
            es: "Reintentar",
            "es-ES": "Reintentar",
            fr: "Réessayer",
            pt: "Tentar de novo",
            "pt-PT": "Tentar novamente",
            it: "Riprova",
            nl: "Opnieuw",
            ja: "再試行",
            ko: "재시도",
        }),
        retrySeconds: insert(
            t({
                en: "Try again in {{count}} s",
                de: "Erneut in {{count}} s",
                es: "Inténtalo de nuevo en {{count}} s",
                "es-ES": "Inténtalo de nuevo en {{count}} s",
                fr: "Réessayez dans {{count}} s",
                pt: "Tente de novo em {{count}} s",
                "pt-PT": "Tente novamente dentro de {{count}} s",
                it: "Riprova tra {{count}} s",
                nl: "Probeer het opnieuw over {{count}} s",
                ja: "{{count}}秒後にもう一度お試しください",
                ko: "{{count}}초 후에 다시 시도해 주세요",
            })
        ),
        retryMinutes: insert(
            t({
                en: "Try again in {{count}} min",
                de: "Erneut in {{count}} Min.",
                es: "Inténtalo de nuevo en {{count}} min",
                "es-ES": "Inténtalo de nuevo en {{count}} min",
                fr: "Réessayez dans {{count}} min",
                pt: "Tente de novo em {{count}} min",
                "pt-PT": "Tente novamente dentro de {{count}} min",
                it: "Riprova tra {{count}} min",
                nl: "Probeer het opnieuw over {{count}} min",
                ja: "{{count}}分後にもう一度お試しください",
                ko: "{{count}}분 후에 다시 시도해 주세요",
            })
        ),
        retryShortly: t({
            en: "Try again shortly",
            de: "Versuch es gleich noch mal",
            es: "Inténtalo de nuevo en un momento",
            "es-ES": "Inténtalo de nuevo en un momento",
            fr: "Réessayez dans un instant",
            pt: "Tente de novo daqui a pouco",
            "pt-PT": "Tente novamente dentro de momentos",
            it: "Riprova tra poco",
            nl: "Probeer het zo meteen opnieuw",
            ja: "しばらくしてからもう一度お試しください",
            ko: "잠시 후 다시 시도해 주세요",
        }),
        unavailable: insert(
            t({
                en: "{{provider}} is not responding. Try again in a moment.",
                de: "{{provider}} antwortet nicht. Versuch es gleich noch mal.",
                es: "{{provider}} no responde. Inténtalo de nuevo en un momento.",
                "es-ES": "{{provider}} no responde. Inténtalo de nuevo en un momento.",
                fr: "{{provider}} ne répond pas. Réessayez dans un instant.",
                pt: "{{provider}} não está respondendo. Tente de novo daqui a pouco.",
                "pt-PT": "{{provider}} não está a responder. Tente novamente dentro de momentos.",
                it: "{{provider}} non risponde. Riprova tra un momento.",
                nl: "{{provider}} reageert niet. Probeer het zo meteen opnieuw.",
                ja: "{{provider}}が応答していません。しばらくしてからもう一度お試しください。",
                ko: "{{provider}}이(가) 응답하지 않아요. 잠시 후 다시 시도해 주세요.",
            })
        ),
    },
    key: "recovery",
} satisfies Dictionary;

export default recovery;
