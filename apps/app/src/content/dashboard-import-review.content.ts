import { insert, plural, t } from "intlayer";
import type { Dictionary } from "intlayer";

interface LocaleOverrides {
    it: string;
    nl: string;
    ja: string;
    ko: string;
    "es-ES"?: string;
    "pt-PT"?: string;
}
interface TextContent extends LocaleOverrides {
    en: string;
    de: string;
    es: string;
    fr: string;
    pt: string;
}

const text = (en: string, de: string, es: string, fr: string, pt: string, overrides: LocaleOverrides) => {
    const { it, nl, ja, ko } = overrides;
    const content: TextContent = { en, de, es, fr, pt, it, nl, ja, ko };
    if (overrides["es-ES"] !== undefined) {
        content["es-ES"] = overrides["es-ES"];
    }
    if (overrides["pt-PT"] !== undefined) {
        content["pt-PT"] = overrides["pt-PT"];
    }
    return t(content);
};

const value = (en: string, de: string, es: string, fr: string, pt: string, overrides: LocaleOverrides) =>
    insert(text(en, de, es, fr, pt, overrides));

const dashboardImportReview = {
    content: {
        steps: {
            categories: text("Categories", "Kategorien", "Categorías", "Catégories", "Categorias", {
                it: "Categorie",
                nl: "Categorieën",
                ja: "カテゴリ",
                ko: "카테고리",
            }),
            undone: text(
                "Import undone",
                "Import rückgängig gemacht",
                "Importación deshecha",
                "Import annulé",
                "Importação desfeita",
                {
                    "es-ES": "Importación deshecha",
                    it: "Importazione annullata",
                    nl: "Import ongedaan gemaakt",
                    ja: "インポートを取り消しました",
                    ko: "가져오기를 되돌렸습니다",
                }
            ),
        },
        status: {
            importStatus: text(
                "Import status",
                "Importstatus",
                "Estado de importación",
                "Statut d'import",
                "Status de importação",
                {
                    it: "Stato import",
                    nl: "Importstatus",
                    ja: "取り込み状態",
                    ko: "가져오기 상태",
                }
            ),
            included: text("Included", "Enthalten", "Incluido", "Inclus", "Incluído", {
                it: "Incluso",
                nl: "Inbegrepen",
                ja: "取り込み",
                ko: "포함",
            }),
            skipped: text("Skipped", "Übersprungen", "Omitido", "Ignoré", "Ignorado", {
                it: "Saltato",
                nl: "Overgeslagen",
                ja: "スキップ",
                ko: "건너뜀",
            }),
        },
        meta: {
            range: value(
                "{{first}} to {{last}}",
                "{{first}} bis {{last}}",
                "{{first}} a {{last}}",
                "{{first}} au {{last}}",
                "{{first}} a {{last}}",
                {
                    "es-ES": "{{first}} a {{last}}",
                    "pt-PT": "{{first}} a {{last}}",
                    it: "{{first}} al {{last}}",
                    nl: "{{first}} tot {{last}}",
                    ja: "{{first}}〜{{last}}",
                    ko: "{{first}} ~ {{last}}",
                }
            ),
            rows: plural({
                one: value("{{count}} row", "{{count}} Zeile", "{{count}} fila", "{{count}} ligne", "{{count}} linha", {
                    it: "{{count}} riga",
                    nl: "{{count}} rij",
                    ja: "{{count}}行",
                    ko: "{{count}}행",
                }),
                other: value(
                    "{{count}} rows",
                    "{{count}} Zeilen",
                    "{{count}} filas",
                    "{{count}} lignes",
                    "{{count}} linhas",
                    {
                        "es-ES": "{{count}} filas",
                        "pt-PT": "{{count}} linhas",
                        it: "{{count}} righe",
                        nl: "{{count}} rijen",
                        ja: "{{count}}行",
                        ko: "{{count}}행",
                    }
                ),
            }),
            stepOf: value(
                "Step {{n}} of {{total}}",
                "Schritt {{n}} von {{total}}",
                "Paso {{n}} de {{total}}",
                "Étape {{n}} sur {{total}}",
                "Passo {{n}} de {{total}}",
                {
                    it: "Passo {{n}} di {{total}}",
                    nl: "Stap {{n}} van {{total}}",
                    ja: "{{total}}ステップ中{{n}}",
                    ko: "{{total}}단계 중 {{n}}단계",
                }
            ),
        },
        review: {
            pickShort: text("Pick", "Wählen", "Elegir", "Choisir", "Escolher", {
                it: "Scegli",
                nl: "Kies",
                ja: "選択",
                ko: "선택",
            }),
            included: text("Included", "Enthalten", "Incluidos", "Inclus", "Incluídos", {
                it: "Inclusi",
                nl: "Inbegrepen",
                ja: "取り込み",
                ko: "포함",
            }),
            includedCount: value(
                "{{included}} of {{total}}",
                "{{included}} von {{total}}",
                "{{included}} de {{total}}",
                "{{included}} sur {{total}}",
                "{{included}} de {{total}}",
                {
                    it: "{{included}} di {{total}}",
                    nl: "{{included}} van {{total}}",
                    ja: "{{total}}件中{{included}}件",
                    ko: "{{total}}건 중 {{included}}건",
                }
            ),
            duplicatesSkipped: text(
                "Duplicates skipped",
                "Duplikate übersprungen",
                "Duplicados omitidos",
                "Doublons ignorés",
                "Duplicados ignorados",
                {
                    it: "Duplicati saltati",
                    nl: "Dubbele overgeslagen",
                    ja: "スキップした重複",
                    ko: "건너뛴 중복",
                }
            ),
            duplicateReason: value(
                "{{name}} · Same day, amount and currency as an existing entry.",
                "{{name}} · Gleicher Tag, Betrag und gleiche Währung wie ein vorhandener Eintrag.",
                "{{name}} · Mismo día, monto y moneda que un movimiento existente.",
                "{{name}} · Même jour, montant et devise qu'une opération existante.",
                "{{name}} · Mesmo dia, valor e moeda de um lançamento existente.",
                {
                    it: "{{name}} · Stesso giorno, importo e valuta di un movimento esistente.",
                    nl: "{{name}} · Zelfde dag, bedrag en valuta als een bestaande boeking.",
                    ja: "{{name}} · 既存の記録と同じ日付・金額・通貨です。",
                    ko: "{{name}} · 기존 기록과 날짜, 금액, 통화가 같습니다.",
                }
            ),
            duplicateReasonShort: text(
                "Duplicate · Same day, amount and currency",
                "Duplikat · Gleicher Tag, Betrag und gleiche Währung",
                "Duplicado · Mismo día, monto y moneda",
                "Doublon · Même jour, montant et devise",
                "Duplicado · Mesmo dia, valor e moeda",
                {
                    it: "Duplicato · Stesso giorno, importo e valuta",
                    nl: "Dubbel · Zelfde dag, bedrag en valuta",
                    ja: "重複 · 同じ日付・金額・通貨",
                    ko: "중복 · 같은 날짜, 금액, 통화",
                }
            ),
            duplicateIncluded: value(
                "{{name}} · Duplicate included by you.",
                "{{name}} · Duplikat von dir aufgenommen.",
                "{{name}} · Duplicado incluido por ti.",
                "{{name}} · Doublon inclus par vous.",
                "{{name}} · Duplicado incluído por você.",
                {
                    it: "{{name}} · Duplicato incluso da te.",
                    nl: "{{name}} · Dubbel door jou meegenomen.",
                    ja: "{{name}} · 重複を手動で取り込みました。",
                    ko: "{{name}} · 중복을 직접 포함했습니다.",
                }
            ),
            duplicateIncludedShort: text(
                "Duplicate included by you",
                "Duplikat von dir aufgenommen",
                "Duplicado incluido por ti",
                "Doublon inclus par vous",
                "Duplicado incluído por você",
                {
                    it: "Duplicato incluso da te",
                    nl: "Dubbel door jou meegenomen",
                    ja: "重複を手動で取り込みました",
                    ko: "중복을 직접 포함했습니다",
                }
            ),
            bulkEdit: text(
                "Bulk edit",
                "Mehrfach bearbeiten",
                "Edición en lote",
                "Modification groupée",
                "Edição em lote",
                {
                    it: "Modifica in blocco",
                    nl: "Bulk bewerken",
                    ja: "一括編集",
                    ko: "일괄 편집",
                }
            ),
            bulkSelected: value(
                "{{count}} selected",
                "{{count}} ausgewählt",
                "{{count}} seleccionados",
                "{{count}} sélectionnées",
                "{{count}} selecionados",
                {
                    it: "{{count}} selezionati",
                    nl: "{{count}} geselecteerd",
                    ja: "{{count}}件選択中",
                    ko: "{{count}}건 선택됨",
                }
            ),
            bulkMixed: text(
                "Mixed directions",
                "Gemischte Richtungen",
                "Direcciones mixtas",
                "Sens mixtes",
                "Direções mistas",
                {
                    it: "Direzioni miste",
                    nl: "Gemengde richtingen",
                    ja: "収支が混在",
                    ko: "수입과 지출 혼합",
                }
            ),
            selectAllNew: text(
                "Select all new",
                "Alle neuen auswählen",
                "Seleccionar todos los nuevos",
                "Tout sélectionner",
                "Selecionar todos os novos",
                {
                    it: "Seleziona tutti i nuovi",
                    nl: "Alle nieuwe selecteren",
                    ja: "新規をすべて選択",
                    ko: "새 항목 모두 선택",
                }
            ),
            clearSelection: text(
                "Clear selection",
                "Auswahl aufheben",
                "Limpiar selección",
                "Effacer la sélection",
                "Limpar seleção",
                {
                    it: "Svuota selezione",
                    nl: "Selectie wissen",
                    ja: "選択を解除",
                    ko: "선택 해제",
                }
            ),
            exitBulk: text(
                "Exit bulk edit",
                "Mehrfachbearbeitung beenden",
                "Salir de edición en lote",
                "Quitter la modification groupée",
                "Sair da edição em lote",
                {
                    it: "Esci dalla modifica in blocco",
                    nl: "Bulk bewerken verlaten",
                    ja: "一括編集を終了",
                    ko: "일괄 편집 종료",
                }
            ),
            resuming: text(
                "Resuming your saved review",
                "Deine gespeicherte Prüfung wird fortgesetzt",
                "Retomando tu revisión guardada",
                "Reprise de votre vérification enregistrée",
                "Retomando sua revisão salva",
                {
                    it: "Ripresa della verifica salvata",
                    nl: "Opgeslagen controle wordt hervat",
                    ja: "保存した確認を再開しています",
                    ko: "저장한 검토를 이어서 진행합니다",
                }
            ),
            retryInterrupted: text(
                "Import interrupted. Retry the saved batch.",
                "Import unterbrochen. Versuch den gespeicherten Stapel erneut.",
                "Importación interrumpida. Reintenta el lote guardado.",
                "Importation interrompue. Réessayez le lot enregistré.",
                "Importação interrompida. Tente de novo o lote salvo.",
                {
                    it: "Importazione interrotta. Riprova il lotto salvato.",
                    nl: "Import onderbroken. Probeer de opgeslagen batch opnieuw.",
                    ja: "インポートが中断されました。保存したバッチを再試行してください。",
                    ko: "가져오기가 중단되었습니다. 저장한 묶음을 다시 시도하세요.",
                }
            ),
            lostBatch: text(
                "Some entries may be saved. Check History before starting again.",
                "Einige Einträge könnten gespeichert sein. Prüfe den Verlauf, bevor du neu beginnst.",
                "Algunos movimientos pueden estar guardados. Revisa el Historial antes de empezar de nuevo.",
                "Certaines opérations peuvent être enregistrées. Vérifiez l'historique avant de recommencer.",
                "Alguns lançamentos podem estar salvos. Confira o Histórico antes de começar de novo.",
                {
                    it: "Alcuni movimenti potrebbero essere salvati. Controlla la Cronologia prima di ricominciare.",
                    nl: "Sommige boekingen kunnen zijn opgeslagen. Controleer Geschiedenis voordat je opnieuw begint.",
                    ja: "一部の記録が保存されている可能性があります。やり直す前に履歴を確認してください。",
                    ko: "일부 기록이 저장되었을 수 있습니다. 다시 시작하기 전에 기록을 확인하세요.",
                }
            ),
            storageBlocked: text(
                "Allow storage for this site before retrying. Nothing was saved.",
                "Erlaub Speicher für diese Seite, bevor du es erneut versuchst. Es wurde nichts gespeichert.",
                "Permite el almacenamiento para este sitio antes de reintentar. No se guardó nada.",
                "Autorisez le stockage pour ce site avant de réessayer. Rien n'a été enregistré.",
                "Permita armazenamento para este site antes de tentar de novo. Nada foi salvo.",
                {
                    it: "Consenti l'archiviazione per questo sito prima di riprovare. Non è stato salvato nulla.",
                    nl: "Sta opslag voor deze site toe voordat je het opnieuw probeert. Er is niets opgeslagen.",
                    ja: "再試行する前にこのサイトのストレージを許可してください。何も保存されていません。",
                    ko: "다시 시도하기 전에 이 사이트의 저장 공간을 허용하세요. 저장된 항목이 없습니다.",
                }
            ),
            nothingToImport: text(
                "Choose at least one entry to import.",
                "Wähle mindestens einen Eintrag zum Importieren.",
                "Elige al menos un movimiento para importar.",
                "Choisissez au moins une opération à importer.",
                "Escolha pelo menos um lançamento para importar.",
                {
                    it: "Scegli almeno un movimento da importare.",
                    nl: "Kies minstens één boeking om te importeren.",
                    ja: "取り込む記録を1件以上選択してください。",
                    ko: "가져올 기록을 하나 이상 선택하세요.",
                }
            ),
            savingTitle: value(
                "Saving {{count}} entries. Keep this tab open.",
                "{{count}} Einträge werden gespeichert. Lass diesen Tab offen.",
                "Guardando {{count}} movimientos. Mantén esta pestaña abierta.",
                "Enregistrement de {{count}} opérations. Gardez cet onglet ouvert.",
                "Salvando {{count}} lançamentos. Mantenha esta aba aberta.",
                {
                    "pt-PT": "A guardar {{count}} registos. Mantenha este separador aberto.",
                    it: "Salvataggio di {{count}} movimenti. Tieni aperta questa scheda.",
                    nl: "{{count}} boekingen opslaan. Laat dit tabblad open.",
                    ja: "{{count}}件を保存中です。このタブを開いたままにしてください。",
                    ko: "{{count}}건을 저장하는 중입니다. 이 탭을 열어 두세요.",
                }
            ),
            savingButton: text("Saving…", "Speichern…", "Guardando…", "Enregistrement…", "Salvando…", {
                "pt-PT": "A guardar…",
                it: "Salvataggio…",
                nl: "Opslaan…",
                ja: "保存中…",
                ko: "저장 중…",
            }),
            statementMatches: value(
                "Matches the statement ending balance of {{end}}.",
                "Stimmt mit dem Endsaldo des Kontoauszugs von {{end}} überein.",
                "Coincide con el saldo final del estado de cuenta de {{end}}.",
                "Correspond au solde final du relevé de {{end}}.",
                "Confere com o saldo final do extrato de {{end}}.",
                {
                    it: "Coincide con il saldo finale dell'estratto conto di {{end}}.",
                    nl: "Komt overeen met het eindsaldo van het afschrift van {{end}}.",
                    ja: "明細書の最終残高{{end}}と一致します。",
                    ko: "명세서 최종 잔액 {{end}}과 일치합니다.",
                }
            ),
            statementAbove: value(
                "{{account}} is {{amount}} above the statement ending balance of {{end}}.",
                "{{account}} liegt {{amount}} über dem Endsaldo des Kontoauszugs von {{end}}.",
                "{{account}} está {{amount}} por encima del saldo final del estado de cuenta de {{end}}.",
                "{{account}} dépasse de {{amount}} le solde final du relevé de {{end}}.",
                "{{account}} está {{amount}} acima do saldo final do extrato de {{end}}.",
                {
                    it: "{{account}} è {{amount}} sopra il saldo finale dell'estratto conto di {{end}}.",
                    nl: "{{account}} ligt {{amount}} boven het eindsaldo van het afschrift van {{end}}.",
                    ja: "{{account}}は明細書の最終残高{{end}}より{{amount}}多いです。",
                    ko: "{{account}}가 명세서 최종 잔액 {{end}}보다 {{amount}} 많습니다.",
                }
            ),
            statementBelow: value(
                "{{account}} is {{amount}} below the statement ending balance of {{end}}.",
                "{{account}} liegt {{amount}} unter dem Endsaldo des Kontoauszugs von {{end}}.",
                "{{account}} está {{amount}} por debajo del saldo final del estado de cuenta de {{end}}.",
                "{{account}} reste {{amount}} sous le solde final du relevé de {{end}}.",
                "{{account}} está {{amount}} abaixo do saldo final do extrato de {{end}}.",
                {
                    it: "{{account}} è {{amount}} sotto il saldo finale dell'estratto conto di {{end}}.",
                    nl: "{{account}} ligt {{amount}} onder het eindsaldo van het afschrift van {{end}}.",
                    ja: "{{account}}は明細書の最終残高{{end}}より{{amount}}少ないです。",
                    ko: "{{account}}가 명세서 최종 잔액 {{end}}보다 {{amount}} 적습니다.",
                }
            ),
            searchCategories: text(
                "Search categories…",
                "Kategorien suchen…",
                "Buscar categorías…",
                "Rechercher des catégories…",
                "Buscar categorias…",
                {
                    it: "Cerca categorie…",
                    nl: "Categorieën zoeken…",
                    ja: "カテゴリを検索…",
                    ko: "카테고리 검색…",
                }
            ),
            noCategories: text(
                "No categories found",
                "Keine Kategorien gefunden",
                "No se encontraron categorías",
                "Aucune catégorie trouvée",
                "Nenhuma categoria encontrada",
                {
                    it: "Nessuna categoria trovata",
                    nl: "Geen categorieën gevonden",
                    ja: "カテゴリが見つかりません",
                    ko: "카테고리를 찾을 수 없습니다",
                }
            ),
        },
        done: {
            entriesImported: text(
                "Entries imported",
                "Importierte Einträge",
                "Movimientos importados",
                "Opérations importées",
                "Lançamentos importados",
                {
                    it: "Movimenti importati",
                    nl: "Geïmporteerde boekingen",
                    ja: "取り込んだ記録",
                    ko: "가져온 기록",
                }
            ),
            importedCount: plural({
                one: value(
                    "{{count}} entry imported",
                    "{{count}} Eintrag importiert",
                    "{{count}} movimiento importado",
                    "{{count}} opération importée",
                    "{{count}} lançamento importado",
                    {
                        it: "{{count}} movimento importato",
                        nl: "{{count}} boeking geïmporteerd",
                        ja: "{{count}}件の記録を取り込みました",
                        ko: "{{count}}건의 기록을 가져왔습니다",
                    }
                ),
                other: value(
                    "{{count}} entries imported",
                    "{{count}} Einträge importiert",
                    "{{count}} movimientos importados",
                    "{{count}} opérations importées",
                    "{{count}} lançamentos importados",
                    {
                        it: "{{count}} movimenti importati",
                        nl: "{{count}} boekingen geïmporteerd",
                        ja: "{{count}}件の記録を取り込みました",
                        ko: "{{count}}건의 기록을 가져왔습니다",
                    }
                ),
            }),
            shareOfSpending: text(
                "Share of spending",
                "Anteil der Ausgaben",
                "Parte del gasto",
                "Part des dépenses",
                "Parte dos gastos",
                {
                    it: "Quota di spesa",
                    nl: "Aandeel van uitgaven",
                    ja: "支出の割合",
                    ko: "지출 비중",
                }
            ),
            account: text("Account", "Konto", "Cuenta", "Compte", "Conta", {
                it: "Conto",
                nl: "Rekening",
                ja: "口座",
                ko: "계좌",
            }),
            saved: text("Saved", "Gespeichert", "Guardado", "Enregistré", "Salvo", {
                it: "Salvato",
                nl: "Opgeslagen",
                ja: "保存済み",
                ko: "저장됨",
            }),
            readBy: text("Read by", "Gelesen von", "Leído por", "Lu par", "Lido por", {
                it: "Letto da",
                nl: "Gelezen door",
                ja: "読み取り元",
                ko: "읽은 위치",
            }),
            undoAvailable: text(
                "Undo available",
                "Rückgängig verfügbar",
                "Deshacer disponible",
                "Annulation disponible",
                "Desfazer disponível",
                {
                    it: "Annullamento disponibile",
                    nl: "Ongedaan maken beschikbaar",
                    ja: "元に戻せます",
                    ko: "실행 취소 가능",
                }
            ),
            untilNextImport: text(
                "Until next import",
                "Bis zum nächsten Import",
                "Hasta la próxima importación",
                "Jusqu'à la prochaine importation",
                "Até a próxima importação",
                {
                    it: "Fino al prossimo import",
                    nl: "Tot de volgende import",
                    ja: "次のインポートまで",
                    ko: "다음 가져오기 전까지",
                }
            ),
            skippedAfterReview: text(
                "Skipped after review",
                "Nach Prüfung übersprungen",
                "Omitidos tras la revisión",
                "Ignorées après vérification",
                "Ignorados após a revisão",
                {
                    it: "Saltati dopo la verifica",
                    nl: "Na controle overgeslagen",
                    ja: "確認後にスキップ",
                    ko: "검토 후 건너뜀",
                }
            ),
            problem: text("Problem", "Problem", "Problema", "Problème", "Problema", {
                it: "Problema",
                nl: "Probleem",
                ja: "問題",
                ko: "문제",
            }),
            correction: text("Correction", "Korrektur", "Corrección", "Correction", "Correção", {
                it: "Correzione",
                nl: "Correctie",
                ja: "修正",
                ko: "수정",
            }),
            invalidDate: text(
                "Invalid date",
                "Ungültiges Datum",
                "Fecha no válida",
                "Date non valide",
                "Data inválida",
                {
                    it: "Data non valida",
                    nl: "Ongeldige datum",
                    ja: "無効な日付",
                    ko: "잘못된 날짜",
                }
            ),
            invalidAmount: text(
                "Invalid amount",
                "Ungültiger Betrag",
                "Monto no válido",
                "Montant non valide",
                "Valor inválido",
                {
                    it: "Importo non valido",
                    nl: "Ongeldig bedrag",
                    ja: "無効な金額",
                    ko: "잘못된 금액",
                }
            ),
            repairsTitle: plural({
                one: value(
                    "{{count}} row needs repairs",
                    "{{count}} Zeile braucht eine Korrektur",
                    "{{count}} fila necesita corrección",
                    "{{count}} ligne à corriger",
                    "{{count}} linha precisa de correção",
                    {
                        it: "{{count}} riga da correggere",
                        nl: "{{count}} rij heeft correctie nodig",
                        ja: "{{count}}行の修正が必要です",
                        ko: "{{count}}개 행 수정 필요",
                    }
                ),
                other: value(
                    "{{count}} rows need repairs",
                    "{{count}} Zeilen brauchen eine Korrektur",
                    "{{count}} filas necesitan corrección",
                    "{{count}} lignes à corriger",
                    "{{count}} linhas precisam de correção",
                    {
                        it: "{{count}} righe da correggere",
                        nl: "{{count}} rijen hebben correctie nodig",
                        ja: "{{count}}行の修正が必要です",
                        ko: "{{count}}개 행 수정 필요",
                    }
                ),
            }),
            skipBoth: text(
                "Skip both rows",
                "Beide Zeilen überspringen",
                "Omitir ambas filas",
                "Ignorer les deux lignes",
                "Ignorar as duas linhas",
                {
                    it: "Salta entrambe le righe",
                    nl: "Beide rijen overslaan",
                    ja: "2行ともスキップ",
                    ko: "두 행 모두 건너뛰기",
                }
            ),
            skipRows: plural({
                one: value(
                    "Skip {{count}} row",
                    "{{count}} Zeile überspringen",
                    "Omitir {{count}} fila",
                    "Ignorer {{count}} ligne",
                    "Ignorar {{count}} linha",
                    {
                        it: "Salta {{count}} riga",
                        nl: "{{count}} rij overslaan",
                        ja: "{{count}}行をスキップ",
                        ko: "{{count}}개 행 건너뛰기",
                    }
                ),
                other: value(
                    "Skip {{count}} rows",
                    "{{count}} Zeilen überspringen",
                    "Omitir {{count}} filas",
                    "Ignorer {{count}} lignes",
                    "Ignorar {{count}} linhas",
                    {
                        it: "Salta {{count}} righe",
                        nl: "{{count}} rijen overslaan",
                        ja: "{{count}}行をスキップ",
                        ko: "{{count}}개 행 건너뛰기",
                    }
                ),
            }),
            repairPending: text(
                "Repair still pending. Undo is unavailable until saving finishes.",
                "Korrektur läuft noch. Rückgängig ist erst nach dem Speichern wieder verfügbar.",
                "La corrección sigue pendiente. Deshacer no está disponible hasta que termine de guardarse.",
                "La correction est still en attente. L'annulation reste indisponible jusqu'à la fin de l'enregistrement.",
                "A correção ainda está pendente. Desfazer fica indisponível até o salvamento terminar.",
                {
                    it: "Correzione ancora in corso. L'annullamento non è disponibile finché il salvataggio non termina.",
                    nl: "Correctie is nog bezig. Ongedaan maken kan pas als het opslaan klaar is.",
                    ja: "修正を保存中です。保存が終わるまで元に戻せません。",
                    ko: "수정 사항을 저장하는 중입니다. 저장이 끝나야 실행 취소할 수 있습니다.",
                }
            ),
            repairFailed: text(
                "Repair failed. Retry with the same corrections.",
                "Korrektur fehlgeschlagen. Versuch es mit denselben Korrekturen erneut.",
                "La corrección falló. Reintenta con las mismas correcciones.",
                "La correction a échoué. Réessayez avec les mêmes corrections.",
                "A correção falhou. Tente de novo com as mesmas correções.",
                {
                    it: "Correzione non riuscita. Riprova con le stesse correzioni.",
                    nl: "Correctie mislukt. Probeer het opnieuw met dezelfde correcties.",
                    ja: "修正を保存できませんでした。同じ修正内容で再試行してください。",
                    ko: "수정에 실패했습니다. 같은 수정 내용으로 다시 시도하세요.",
                }
            ),
            undoAvailableNote: text(
                "Undo is available until your next import.",
                "Rückgängig ist bis zu deinem nächsten Import möglich.",
                "Puedes deshacer hasta tu próxima importación.",
                "L'annulation reste possible jusqu'à votre prochaine importation.",
                "Dá para desfazer até a sua próxima importação.",
                {
                    it: "Puoi annullare fino al prossimo import.",
                    nl: "Ongedaan maken kan tot je volgende import.",
                    ja: "次のインポートまで元に戻せます。",
                    ko: "다음 가져오기 전까지 실행 취소할 수 있습니다.",
                }
            ),
            undoneDetail: text(
                "You can import this file again.",
                "Du kannst diese Datei erneut importieren.",
                "Puedes importar este archivo de nuevo.",
                "Vous pouvez importer à nouveau ce fichier.",
                "Você pode importar este arquivo de novo.",
                {
                    it: "Puoi importare di nuovo questo file.",
                    nl: "Je kunt dit bestand opnieuw importeren.",
                    ja: "このファイルをもう一度インポートできます。",
                    ko: "이 파일을 다시 가져올 수 있습니다.",
                }
            ),
            accountBack: value(
                "{{account}} is back to {{amount}}",
                "{{account}} steht wieder auf {{amount}}",
                "{{account}} volvió a {{amount}}",
                "{{account}} est revenu à {{amount}}",
                "{{account}} voltou para {{amount}}",
                {
                    it: "{{account}} è tornato a {{amount}}",
                    nl: "{{account}} staat weer op {{amount}}",
                    ja: "{{account}}は{{amount}}に戻りました",
                    ko: "{{account}}가 {{amount}}로 돌아왔습니다",
                }
            ),
        },
    },
    key: "dashboard-import-review",
} satisfies Dictionary;

export default dashboardImportReview;
