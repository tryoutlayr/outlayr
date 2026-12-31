import { t } from "intlayer";
import type { Dictionary } from "intlayer";

const tour = {
    content: {
        "tour.balances": t({
            en: "Tap + to add an account, a debt or a goal, or a limit in Categories.",
            de: "Tippe auf +, um ein Konto, eine Schuld oder ein Sparziel hinzuzufügen, oder ein Limit unter Kategorien.",
            es: "Toca + para agregar una cuenta, una deuda o una meta, o un límite en Categorías.",
            "es-ES": "Toca + para añadir una cuenta, una deuda o una meta, o un límite en Categorías.",
            fr: "Touchez + pour ajouter un compte, une dette ou un objectif, ou une limite dans Catégories.",
            pt: "Toque em + para adicionar uma conta, uma dívida ou uma meta, ou um limite em Categorias.",
            "pt-PT": "Toque em + para adicionar uma conta, uma dívida ou um objetivo, ou um limite em Categorias.",
        }),
        "tour.done": t({
            en: "Done",
            de: "Fertig",
            es: "Listo",
            "es-ES": "Hecho",
            fr: "Terminer",
            pt: "Pronto",
            "pt-PT": "Concluir",
        }),
        "tour.gotIt": t({
            en: "Got it",
            de: "Verstanden",
            es: "Entendido",
            fr: "Compris",
            pt: "Entendi",
            "pt-PT": "Percebi",
        }),
        "tour.insights": t({
            en: "Open any row to dig deeper, from the breakdown to your yearly plan.",
            de: "Öffne eine Zeile für mehr Details, von der Aufschlüsselung bis zu deinem Jahresplan.",
            es: "Abre cualquier fila para ver más, desde el desglose hasta tu plan del año.",
            fr: "Ouvrez une ligne pour aller plus loin, du détail à votre plan de l'année.",
            pt: "Abra qualquer linha para ver mais, do detalhamento ao seu plano do ano.",
            "pt-PT": "Abra qualquer linha para ver mais, da discriminação ao seu plano do ano.",
        }),
        "tour.log.add": t({
            en: "Tap + to add an expense, income or a transfer.",
            de: "Tippe auf +, um eine Ausgabe, Einnahme oder Umbuchung hinzuzufügen.",
            es: "Toca + para agregar un gasto, un ingreso o una transferencia.",
            "es-ES": "Toca + para añadir un gasto, un ingreso o una transferencia.",
            fr: "Touchez + pour ajouter une dépense, un revenu ou un virement.",
            pt: "Toque em + para adicionar uma despesa, uma receita ou uma transferência.",
            "pt-PT": "Toca em + para adicionar uma despesa, uma receita ou uma transferência.",
        }),
        "tour.log.profiles": t({
            en: "Tap the title to switch profiles, like work or family.",
            de: "Tippe auf den Titel, um das Profil zu wechseln, etwa Arbeit oder Familie.",
            es: "Toca el título para cambiar de perfil, como trabajo o familia.",
            fr: "Touchez le titre pour changer de profil, comme travail ou famille.",
            pt: "Toque no título para trocar de perfil, como trabalho ou família.",
            "pt-PT": "Toque no título para mudar de perfil, como trabalho ou família.",
        }),
        "tour.log.search": t({
            en: "Search past entries by note, category or amount.",
            de: "Durchsuche vergangene Einträge nach Notiz, Kategorie oder Betrag.",
            es: "Busca registros pasados por nota, categoría o monto.",
            "es-ES": "Busca registros pasados por nota, categoría o importe.",
            fr: "Recherchez les opérations passées par note, catégorie ou montant.",
            pt: "Busque lançamentos passados por nota, categoria ou valor.",
            "pt-PT": "Pesquise registos passados por nota, categoria ou valor.",
        }),
        "tour.next": t({
            en: "Next",
            de: "Weiter",
            es: "Siguiente",
            fr: "Suivant",
            pt: "Próximo",
            "pt-PT": "Seguinte",
        }),
        "tour.settings": t({
            en: "Set up Automation and AI, and purchases log themselves.",
            de: "Richte Automatisierung und KI ein, dann erfassen sich Käufe von selbst.",
            es: "Configura Automatización e IA y tus compras se registran solas.",
            fr: "Configurez Automatisation et IA, et vos achats s'enregistrent seuls.",
            pt: "Configure Automação e IA, e suas compras se registram sozinhas.",
            "pt-PT": "Configure Automatização e IA, e as suas compras registam-se sozinhas.",
        }),
        "tour.skip": t({
            en: "Skip",
            de: "Überspringen",
            es: "Omitir",
            fr: "Passer",
            pt: "Pular",
            "pt-PT": "Saltar",
        }),
        "tour.subscriptions": t({
            en: "Your subscriptions and other repeating charges live here. Tap to see them all, change one or stop it.",
            de: "Hier findest du deine Abos und andere wiederkehrende Zahlungen. Tippe, um alle zu sehen, eine zu ändern oder zu beenden.",
            es: "Aquí están tus suscripciones y otros cobros que se repiten. Toca para verlos todos, cambiar uno o detenerlo.",
            "es-ES":
                "Aquí están tus suscripciones y otros cargos que se repiten. Toca para verlos todos, cambiar uno o pararlo.",
            fr: "Vos abonnements et autres paiements récurrents sont ici. Touchez pour tous les voir, en modifier un ou l'arrêter.",
            pt: "Aqui ficam suas assinaturas e outras cobranças recorrentes. Toque para ver todas, alterar uma ou encerrá-la.",
            "pt-PT":
                "Aqui ficam as suas subscrições e outras cobranças recorrentes. Toque para ver todas, alterar uma ou terminá-la.",
        }),
        "tour.step": t({
            en: "{current} of {total}",
            de: "{current} von {total}",
            es: "{current} de {total}",
            fr: "{current} sur {total}",
            pt: "{current} de {total}",
        }),
    },
    key: "tour" as const,
} satisfies Dictionary;

export default tour;
