import { insert, t } from "intlayer";
import type { Dictionary } from "intlayer";

const dashboardInsightsShell = {
    content: {
        allAccounts: t({
            en: "All accounts",
            de: "Alle Konten",
            es: "Todas las cuentas",
            fr: "Tous les comptes",
            pt: "Todas as contas",
            it: "Tutti i conti",
            nl: "Alle rekeningen",
            ja: "すべての口座",
            ko: "모든 계좌",
        }),
        kpi: {
            dayLogged: insert(
                t({
                    en: "{{count}} day logged",
                    de: "{{count}} Tag erfasst",
                    es: "{{count}} día registrado",
                    fr: "{{count}} jour enregistré",
                    pt: "{{count}} dia registrado",
                    it: "{{count}} giorno registrato",
                    nl: "{{count}} dag vastgelegd",
                    ja: "{{count}}日記録",
                    ko: "{{count}}일 기록",
                })
            ),
            daysLogged: insert(
                t({
                    en: "{{count}} days logged",
                    de: "{{count}} Tage erfasst",
                    es: "{{count}} días registrados",
                    fr: "{{count}} jours enregistrés",
                    pt: "{{count}} dias registrados",
                    it: "{{count}} giorni registrati",
                    nl: "{{count}} dagen vastgelegd",
                    ja: "{{count}}日記録",
                    ko: "{{count}}일 기록",
                })
            ),
            depositMany: insert(
                t({
                    en: "{{count}} deposits",
                    de: "{{count}} Einzahlungen",
                    es: "{{count}} depósitos",
                    fr: "{{count}} dépôts",
                    pt: "{{count}} depósitos",
                    it: "{{count}} depositi",
                    nl: "{{count}} stortingen",
                    ja: "入金{{count}}件",
                    ko: "입금 {{count}}건",
                })
            ),
            depositOne: insert(
                t({
                    en: "{{count}} deposit",
                    de: "{{count}} Einzahlung",
                    es: "{{count}} depósito",
                    fr: "{{count}} dépôt",
                    pt: "{{count}} depósito",
                    it: "{{count}} deposito",
                    nl: "{{count}} storting",
                    ja: "入金{{count}}件",
                    ko: "입금 {{count}}건",
                })
            ),
            entries: t({
                en: "Entries",
                de: "Einträge",
                es: "Movimientos",
                fr: "Opérations",
                pt: "Lançamentos",
                it: "Movimenti",
                nl: "Transacties",
                ja: "記録",
                ko: "기록",
            }),
        },
    },
    key: "dashboard-insights-shell",
} satisfies Dictionary;

export default dashboardInsightsShell;
