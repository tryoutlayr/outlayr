import { t } from "intlayer";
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
    },
    key: "dashboard-insights-shell",
} satisfies Dictionary;

export default dashboardInsightsShell;
