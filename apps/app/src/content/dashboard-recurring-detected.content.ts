import { insert, plural, t } from "intlayer";
import type { Dictionary } from "intlayer";

const dashboardRecurringDetected = {
    content: {
        queue: {
            entries: plural({
                one: insert(
                    t({
                        en: "{{count}} entry",
                        de: "{{count}} Eintrag",
                        es: "{{count}} movimiento",
                        "es-ES": "{{count}} movimiento",
                        fr: "{{count}} opération",
                        pt: "{{count}} lançamento",
                        "pt-PT": "{{count}} registo",
                        it: "{{count}} movimento",
                        nl: "{{count}} transactie",
                        ja: "{{count}}件の記録",
                        ko: "기록 {{count}}건",
                    })
                ),
                other: insert(
                    t({
                        en: "{{count}} entries",
                        de: "{{count}} Einträge",
                        es: "{{count}} movimientos",
                        "es-ES": "{{count}} movimientos",
                        fr: "{{count}} opérations",
                        pt: "{{count}} lançamentos",
                        "pt-PT": "{{count}} registos",
                        it: "{{count}} movimenti",
                        nl: "{{count}} transacties",
                        ja: "{{count}}件の記録",
                        ko: "기록 {{count}}건",
                    })
                ),
            }),
            hiddenTitle: insert(
                t({
                    en: "Detected · {{count}}",
                    de: "Erkannt · {{count}}",
                    es: "Detectados · {{count}}",
                    "es-ES": "Detectados · {{count}}",
                    fr: "Détectés · {{count}}",
                    pt: "Detectados · {{count}}",
                    "pt-PT": "Detetados · {{count}}",
                    it: "Rilevati · {{count}}",
                    nl: "Herkend · {{count}}",
                    ja: "検出済み · {{count}}",
                    ko: "감지됨 · {{count}}",
                })
            ),
        },
        review: {
            firstPayment: t({
                en: "First payment",
                de: "Erste Zahlung",
                es: "Primer pago",
                "es-ES": "Primer pago",
                fr: "Premier paiement",
                pt: "Primeiro pagamento",
                "pt-PT": "Primeiro pagamento",
                it: "Primo addebito",
                nl: "Eerste betaling",
                ja: "初回支払い",
                ko: "첫 결제",
            }),
            newMonthlySpend: t({
                en: "New monthly spend",
                de: "Neue monatliche Ausgaben",
                es: "Nuevo gasto mensual",
                "es-ES": "Nuevo gasto mensual",
                fr: "Nouvelles dépenses mensuelles",
                pt: "Novo gasto mensal",
                "pt-PT": "Novo gasto mensal",
                it: "Nuova spesa mensile",
                nl: "Nieuwe maanduitgaven",
                ja: "新しい月額支出",
                ko: "새 월 지출",
            }),
            perMonth: insert(
                t({
                    en: "{{amount}} / mo",
                    de: "{{amount}} / Monat",
                    es: "{{amount}} / mes",
                    "es-ES": "{{amount}} / mes",
                    fr: "{{amount}} / mois",
                    pt: "{{amount}} / mês",
                    "pt-PT": "{{amount}} / mês",
                    it: "{{amount}} / mese",
                    nl: "{{amount}} / maand",
                    ja: "{{amount}} / 月",
                    ko: "{{amount}} / 월",
                })
            ),
            position: insert(
                t({
                    en: "{{at}} of {{total}}",
                    de: "{{at}} von {{total}}",
                    es: "{{at}} de {{total}}",
                    "es-ES": "{{at}} de {{total}}",
                    fr: "{{at}} sur {{total}}",
                    pt: "{{at}} de {{total}}",
                    "pt-PT": "{{at}} de {{total}}",
                    it: "{{at}} di {{total}}",
                    nl: "{{at}} van {{total}}",
                    ja: "{{total}}件中{{at}}件",
                    ko: "{{total}}건 중 {{at}}건",
                })
            ),
            titlePosition: insert(
                t({
                    en: "{{name}} · {{at}} of {{total}}",
                    de: "{{name}} · {{at}} von {{total}}",
                    es: "{{name}} · {{at}} de {{total}}",
                    "es-ES": "{{name}} · {{at}} de {{total}}",
                    fr: "{{name}} · {{at}} sur {{total}}",
                    pt: "{{name}} · {{at}} de {{total}}",
                    "pt-PT": "{{name}} · {{at}} de {{total}}",
                    it: "{{name}} · {{at}} di {{total}}",
                    nl: "{{name}} · {{at}} van {{total}}",
                    ja: "{{name}} · {{total}}件中{{at}}件",
                    ko: "{{name}} · {{total}}건 중 {{at}}건",
                })
            ),
            toConfirm: insert(
                t({
                    en: "{{count}} to confirm",
                    de: "{{count}} zu bestätigen",
                    es: "{{count}} por confirmar",
                    "es-ES": "{{count}} por confirmar",
                    fr: "{{count}} à confirmer",
                    pt: "{{count}} para confirmar",
                    "pt-PT": "{{count}} para confirmar",
                    it: "{{count}} da confermare",
                    nl: "{{count}} te bevestigen",
                    ja: "確認待ち{{count}}件",
                    ko: "확인할 항목 {{count}}건",
                })
            ),
        },
    },
    key: "dashboard-recurring-detected",
} satisfies Dictionary;

export default dashboardRecurringDetected;
