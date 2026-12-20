import { insert, t } from "intlayer";
import type { Dictionary } from "intlayer";

const dashboardDebtsDialogs = {
    content: {
        actions: {
            close: t({
                en: "Close",
                de: "Schließen",
                es: "Cerrar",
                "es-ES": "Cerrar",
                fr: "Fermer",
                pt: "Fechar",
                "pt-PT": "Fechar",
                it: "Chiudi",
                nl: "Sluiten",
                ja: "閉じる",
                ko: "닫기",
            }),
        },
        deleteConfirm: {
            body: insert(
                t({
                    en: "Everything recorded with them is deleted too. This includes {{count}} movements and a {{amount}} balance.",
                    de: "Alles, was mit dieser Person erfasst wurde, wird ebenfalls gelöscht. Dazu gehören {{count}} Bewegungen und ein Saldo von {{amount}}.",
                    es: "También se elimina todo lo registrado con esta persona. Esto incluye {{count}} movimientos y un saldo de {{amount}}.",
                    "es-ES":
                        "También se elimina todo lo registrado con esta persona. Esto incluye {{count}} movimientos y un saldo de {{amount}}.",
                    fr: "Tout ce qui est enregistré avec cette personne est aussi supprimé. Cela comprend {{count}} mouvements et un solde de {{amount}}.",
                    pt: "Tudo o que foi registrado com essa pessoa também é excluído. Isso inclui {{count}} movimentos e um saldo de {{amount}}.",
                    "pt-PT":
                        "Tudo o que foi registado com esta pessoa também é eliminado. Isto inclui {{count}} movimentos e um saldo de {{amount}}.",
                    it: "Verrà eliminato anche tutto ciò che è registrato con questa persona. Include {{count}} movimenti e un saldo di {{amount}}.",
                    nl: "Alles wat met deze persoon is vastgelegd wordt ook verwijderd. Dit omvat {{count}} transacties en een saldo van {{amount}}.",
                    ja: "この相手との記録もすべて削除されます。{{count}}件の記録と{{amount}}の残高が含まれます。",
                    ko: "이 사람과 기록한 내용도 모두 삭제돼요. 기록 {{count}}건과 잔액 {{amount}}이(가) 포함돼요.",
                })
            ),
            bodyOne: insert(
                t({
                    en: "Everything recorded with them is deleted too. This includes 1 movement and a {{amount}} balance.",
                    de: "Alles, was mit dieser Person erfasst wurde, wird ebenfalls gelöscht. Dazu gehören 1 Bewegung und ein Saldo von {{amount}}.",
                    es: "También se elimina todo lo registrado con esta persona. Esto incluye 1 movimiento y un saldo de {{amount}}.",
                    "es-ES":
                        "También se elimina todo lo registrado con esta persona. Esto incluye 1 movimiento y un saldo de {{amount}}.",
                    fr: "Tout ce qui est enregistré avec cette personne est aussi supprimé. Cela comprend 1 mouvement et un solde de {{amount}}.",
                    pt: "Tudo o que foi registrado com essa pessoa também é excluído. Isso inclui 1 movimento e um saldo de {{amount}}.",
                    "pt-PT":
                        "Tudo o que foi registado com esta pessoa também é eliminado. Isto inclui 1 movimento e um saldo de {{amount}}.",
                    it: "Verrà eliminato anche tutto ciò che è registrato con questa persona. Include 1 movimento e un saldo di {{amount}}.",
                    nl: "Alles wat met deze persoon is vastgelegd wordt ook verwijderd. Dit omvat 1 transactie en een saldo van {{amount}}.",
                    ja: "この相手との記録もすべて削除されます。1件の記録と{{amount}}の残高が含まれます。",
                    ko: "이 사람과 기록한 내용도 모두 삭제돼요. 기록 1건과 잔액 {{amount}}이(가) 포함돼요.",
                })
            ),
            title: insert(
                t({
                    en: "Delete {{name}}?",
                    de: "{{name}} löschen?",
                    es: "¿Eliminar a {{name}}?",
                    "es-ES": "¿Eliminar a {{name}}?",
                    fr: "Supprimer {{name}} ?",
                    pt: "Excluir {{name}}?",
                    "pt-PT": "Eliminar {{name}}?",
                    it: "Elimina {{name}}?",
                    nl: "{{name}} verwijderen?",
                    ja: "{{name}}を削除しますか？",
                    ko: "{{name}} 삭제할까요?",
                })
            ),
        },
        payTitles: {
            gotPaidBack: insert(
                t({
                    en: "Got paid back · {{name}}",
                    de: "Zurückbekommen · {{name}}",
                    es: "Me pagaron · {{name}}",
                    "es-ES": "Me pagaron · {{name}}",
                    fr: "On m'a remboursé · {{name}}",
                    pt: "Me pagaram · {{name}}",
                    "pt-PT": "Me pagaram · {{name}}",
                    it: "Mi hanno restituito · {{name}}",
                    nl: "Terugbetaald gekregen · {{name}}",
                    ja: "返してもらった · {{name}}",
                    ko: "돌려받음 · {{name}}",
                })
            ),
            pay: insert(
                t({
                    en: "Pay {{name}}",
                    de: "{{name}} bezahlen",
                    es: "Pagarle a {{name}}",
                    "es-ES": "Pagar a {{name}}",
                    fr: "Payer {{name}}",
                    pt: "Pagar {{name}}",
                    "pt-PT": "Pagar a {{name}}",
                    it: "Paga {{name}}",
                    nl: "{{name}} betalen",
                    ja: "{{name}}に支払う",
                    ko: "{{name}}에게 지불",
                })
            ),
        },
        settle: {
            cleared: t({
                en: "Already cleared",
                de: "Bereits beglichen",
                es: "Ya está saldada",
                "es-ES": "Ya está saldada",
                fr: "Déjà soldé",
                pt: "Já está quitada",
                "pt-PT": "Já está saldada",
                it: "Già saldato",
                nl: "Al afbetaald",
                ja: "すでに完済しています",
                ko: "이미 상환 완료됐어요",
            }),
        },
    },
    key: "dashboard-debts-dialogs",
} satisfies Dictionary;

export default dashboardDebtsDialogs;
