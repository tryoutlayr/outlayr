import { insert, t } from "intlayer";
import type { Dictionary } from "intlayer";

const exchange = {
    content: {
        currency: t({
            en: "Currency",
            de: "Währung",
            es: "Moneda",
            fr: "Devise",
            pt: "Moeda",
            it: "Valuta",
            nl: "Valuta",
            ja: "通貨",
            ko: "통화",
        }),
        amountIn: insert(
            t({
                en: "Amount in {{name}}",
                de: "Betrag in {{name}}",
                es: "Monto en {{name}}",
                "es-ES": "Importe en {{name}}",
                fr: "Montant en {{name}}",
                pt: "Valor em {{name}}",
                it: "Importo in {{name}}",
                nl: "Bedrag in {{name}}",
                ja: "{{name}}での金額",
                ko: "{{name}} 금액",
            })
        ),
        legAmount: insert(
            t({
                en: "{{leg}} in {{name}}",
                de: "{{leg}} in {{name}}",
                es: "{{leg}} en {{name}}",
                "es-ES": "{{leg}} en {{name}}",
                fr: "{{leg}} en {{name}}",
                pt: "{{leg}} em {{name}}",
                it: "{{leg}} in {{name}}",
                nl: "{{leg}} in {{name}}",
                ja: "{{leg}}（{{name}}）",
                ko: "{{name}} 기준 {{leg}}",
            })
        ),
        ratePer: insert(
            t({
                en: "{{from}} per {{to}}",
                de: "{{from}} pro {{to}}",
                es: "{{from}} por {{to}}",
                "es-ES": "{{from}} por {{to}}",
                fr: "{{from}} par {{to}}",
                pt: "{{from}} por {{to}}",
                it: "{{from}} per {{to}}",
                nl: "{{from}} per {{to}}",
                ja: "{{to}}あたり{{from}}",
                ko: "{{to}}당 {{from}}",
            })
        ),
        myRate: t({
            en: "My rate",
            de: "Mein Kurs",
            es: "Mi tasa",
            "es-ES": "Mi tipo de cambio",
            fr: "Mon taux",
            pt: "Minha cotação",
            "pt-PT": "A minha cotação",
            it: "Il mio tasso",
            nl: "Mijn koers",
            ja: "自分のレート",
            ko: "내 환율",
        }),
        officialRate: insert(
            t({
                en: "Official {{amount}}",
                de: "Offiziell {{amount}}",
                es: "Oficial {{amount}}",
                "es-ES": "Oficial {{amount}}",
                fr: "Officiel {{amount}}",
                pt: "Oficial {{amount}}",
                it: "Ufficiale {{amount}}",
                nl: "Officieel {{amount}}",
                ja: "公定 {{amount}}",
                ko: "공식 {{amount}}",
            })
        ),
        useOfficialRate: t({
            en: "Use official rate",
            de: "Offiziellen Kurs verwenden",
            es: "Usar tasa oficial",
            "es-ES": "Usar tipo de cambio oficial",
            fr: "Utiliser le taux officiel",
            pt: "Usar cotação oficial",
            it: "Usa il tasso ufficiale",
            nl: "Officiële koers gebruiken",
            ja: "公定レートを使う",
            ko: "공식 환율 사용",
        }),
    },
    key: "exchange",
} satisfies Dictionary;

export default exchange;
