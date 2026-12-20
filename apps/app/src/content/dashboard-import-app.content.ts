import { t } from "intlayer";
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

const dashboardImportApp = {
    content: {
        bar: {
            back: text("Back", "Zurück", "Atrás", "Retour", "Voltar", {
                it: "Indietro",
                nl: "Terug",
                ja: "戻る",
                ko: "뒤로",
            }),
            cancel: text("Cancel", "Abbrechen", "Cancelar", "Annuler", "Cancelar", {
                it: "Annulla",
                nl: "Annuleren",
                ja: "キャンセル",
                ko: "취소",
            }),
            close: text("Close", "Schließen", "Cerrar", "Fermer", "Fechar", {
                it: "Chiudi",
                nl: "Sluiten",
                ja: "閉じる",
                ko: "닫기",
            }),
            done: text("Done", "Fertig", "Listo", "Terminé", "Concluir", {
                "es-ES": "Hecho",
                it: "Fatto",
                nl: "Klaar",
                ja: "完了",
                ko: "완료",
            }),
            history: text("History", "Verlauf", "Historial", "Historique", "Histórico", {
                it: "Cronologia",
                nl: "Geschiedenis",
                ja: "履歴",
                ko: "기록",
            }),
        },
        rail: {
            summary: text("Summary", "Übersicht", "Resumen", "Résumé", "Resumo", {
                it: "Riepilogo",
                nl: "Overzicht",
                ja: "概要",
                ko: "요약",
            }),
            fileSummary: text(
                "File summary",
                "Dateiübersicht",
                "Resumen del archivo",
                "Résumé du fichier",
                "Resumo do arquivo",
                { it: "Riepilogo del file", nl: "Bestandsoverzicht", ja: "ファイルの概要", ko: "파일 요약" }
            ),
            before: text("Before", "Vorher", "Antes", "Avant", "Antes", {
                it: "Prima",
                nl: "Voor",
                ja: "前",
                ko: "이전",
            }),
            netChange: text("Net change", "Nettoveränderung", "Cambio neto", "Variation nette", "Variação líquida", {
                it: "Variazione netta",
                nl: "Nettoverschil",
                ja: "純増減",
                ko: "순변동",
            }),
            afterImport: text(
                "After import",
                "Nach dem Import",
                "Después de importar",
                "Après l'import",
                "Depois da importação",
                { it: "Dopo l'importazione", nl: "Na het importeren", ja: "インポート後", ko: "가져오기 후" }
            ),
            stepPath: text(
                "{step} / {page}",
                "{step} / {page}",
                "{step} / {page}",
                "{step} / {page}",
                "{step} / {page}",
                { it: "{step} / {page}", nl: "{step} / {page}", ja: "{step} / {page}", ko: "{step} / {page}" }
            ),
            comesOver: text(
                "Comes over",
                "Wird übernommen",
                "Qué se importa",
                "Ce qui est importé",
                "O que vem junto",
                { it: "Cosa viene importato", nl: "Wat meekomt", ja: "取り込まれるもの", ko: "가져오는 항목" }
            ),
            imported: text("Imported", "Importiert", "Importado", "Importé", "Importado", {
                it: "Importato",
                nl: "Geïmporteerd",
                ja: "インポート済み",
                ko: "가져옴",
            }),
            undone: text("Undone", "Rückgängig", "Deshecho", "Annulé", "Desfeito", {
                it: "Annullato",
                nl: "Ongedaan gemaakt",
                ja: "取り消し済み",
                ko: "되돌림",
            }),
            readBy: text("Read by", "Gelesen von", "Leído por", "Lu par", "Lido por", {
                it: "Letto da",
                nl: "Gelezen door",
                ja: "読み取り元",
                ko: "읽은 곳",
            }),
            thisDevice: text("This device", "Dieses Gerät", "Este dispositivo", "Cet appareil", "Este dispositivo", {
                it: "Questo dispositivo",
                nl: "Dit apparaat",
                ja: "この端末",
                ko: "이 기기",
            }),
            entries: text("Entries", "Einträge", "Movimientos", "Opérations", "Lançamentos", {
                it: "Movimenti",
                nl: "Transacties",
                ja: "記録",
                ko: "기록",
            }),
            rowsInBackup: text(
                "Rows in backup",
                "Zeilen in der Sicherung",
                "Filas en la copia",
                "Lignes dans la sauvegarde",
                "Linhas na cópia",
                { it: "Righe nel backup", nl: "Rijen in de back-up", ja: "バックアップ内の行", ko: "백업 행" }
            ),
            accounts: text("Accounts", "Konten", "Cuentas", "Comptes", "Contas", {
                it: "Conti",
                nl: "Rekeningen",
                ja: "口座",
                ko: "계좌",
            }),
            categories: text("Categories", "Kategorien", "Categorías", "Catégories", "Categorias", {
                it: "Categorie",
                nl: "Categorieën",
                ja: "カテゴリ",
                ko: "카테고리",
            }),
        },
        steps: {
            upload: text("Upload", "Hochladen", "Subir", "Importer", "Enviar", {
                it: "Carica",
                nl: "Uploaden",
                ja: "アップロード",
                ko: "업로드",
            }),
            overview: text("Overview", "Übersicht", "Resumen", "Aperçu", "Visão geral", {
                it: "Panoramica",
                nl: "Overzicht",
                ja: "概要",
                ko: "개요",
            }),
            done: text("Done", "Fertig", "Listo", "Terminé", "Concluído", {
                it: "Fatto",
                nl: "Klaar",
                ja: "完了",
                ko: "완료",
            }),
            undone: text(
                "Import undone",
                "Import rückgängig gemacht",
                "Importación deshecha",
                "Import annulé",
                "Importação desfeita",
                {
                    it: "Importazione annullata",
                    nl: "Import ongedaan gemaakt",
                    ja: "インポートを取り消しました",
                    ko: "가져오기를 되돌렸어요",
                }
            ),
        },
        intro: {
            note: text(
                "Review everything before importing. You can undo the latest import from History.",
                "Prüfe alles vor dem Importieren. Du kannst den letzten Import im Verlauf rückgängig machen.",
                "Revisa todo antes de importar. Puedes deshacer la última importación desde el Historial.",
                "Vérifiez tout avant d'importer. Vous pouvez annuler le dernier import depuis l'historique.",
                "Revise tudo antes de importar. Você pode desfazer a última importação no Histórico.",
                {
                    it: "Controlla tutto prima di importare. Puoi annullare l'ultima importazione dalla Cronologia.",
                    nl: "Controleer alles voordat je importeert. Je kunt de laatste import ongedaan maken via Geschiedenis.",
                    ja: "インポートする前にすべて確認できます。最後のインポートは履歴から取り消せます。",
                    ko: "가져오기 전에 모든 내용을 확인하세요. 마지막 가져오기는 기록에서 되돌릴 수 있어요.",
                }
            ),
            getFile: text(
                "Get the file",
                "Datei holen",
                "Consigue el archivo",
                "Obtenir le fichier",
                "Obter o arquivo",
                { it: "Ottieni il file", nl: "Bestand ophalen", ja: "ファイルを用意", ko: "파일 준비" }
            ),
            comesOver: text(
                "Comes over",
                "Wird übernommen",
                "Qué se importa",
                "Ce qui est importé",
                "O que vem junto",
                { it: "Cosa viene importato", nl: "Wat meekomt", ja: "取り込まれるもの", ko: "가져오는 항목" }
            ),
            moneyManager: {
                title: text(
                    "Back up Money Manager",
                    "Money Manager sichern",
                    "Respalda Money Manager",
                    "Sauvegardez Money Manager",
                    "Faça backup do Money Manager",
                    {
                        it: "Esegui il backup di Money Manager",
                        nl: "Maak een back-up van Money Manager",
                        ja: "Money Managerをバックアップ",
                        ko: "Money Manager 백업하기",
                    }
                ),
                choose: text(
                    "Choose file",
                    "Datei auswählen",
                    "Elegir archivo",
                    "Choisir un fichier",
                    "Escolher arquivo",
                    { it: "Scegli file", nl: "Bestand kiezen", ja: "ファイルを選ぶ", ko: "파일 선택" }
                ),
                drop: text(
                    "Drop the backup here",
                    "Lege die Sicherung hier ab",
                    "Suelta la copia aquí",
                    "Déposez la sauvegarde ici",
                    "Solte a cópia aqui",
                    {
                        it: "Trascina qui il backup",
                        nl: "Zet de back-up hier neer",
                        ja: "バックアップをここにドロップ",
                        ko: "백업을 여기에 놓으세요",
                    }
                ),
                release: text(
                    "Release to read the backup",
                    "Loslassen, um die Sicherung zu lesen",
                    "Suelta para leer la copia",
                    "Relâchez pour lire la sauvegarde",
                    "Solte para ler a cópia",
                    {
                        it: "Rilascia per leggere il backup",
                        nl: "Laat los om de back-up te lezen",
                        ja: "離してバックアップを読み取る",
                        ko: "놓으면 백업을 읽어요",
                    }
                ),
                steps: [
                    text(
                        "Open Settings in Money Manager by Orange Dog.",
                        "Öffne die Einstellungen in Money Manager von Orange Dog.",
                        "Abre Ajustes en Money Manager de Orange Dog.",
                        "Ouvrez Paramètres dans Money Manager par Orange Dog.",
                        "Abra Configurações no Money Manager da Orange Dog.",
                        {
                            it: "Apri Impostazioni in Money Manager di Orange Dog.",
                            nl: "Open Instellingen in Money Manager van Orange Dog.",
                            ja: "Money Manager by Orange Dogの設定を開きます。",
                            ko: "Money Manager by Orange Dog의 설정을 여세요.",
                        }
                    ),
                    text(
                        "Choose Backup and create a .mmbackup file.",
                        "Wähle Backup und erstelle eine .mmbackup-Datei.",
                        "Elige Respaldo y crea un archivo .mmbackup.",
                        "Choisissez Sauvegarde et créez un fichier .mmbackup.",
                        "Escolha Backup e crie um arquivo .mmbackup.",
                        {
                            it: "Scegli Backup e crea un file .mmbackup.",
                            nl: "Kies Back-up en maak een .mmbackup-bestand.",
                            ja: "バックアップを選んで.mmbackupファイルを作成します。",
                            ko: "백업을 선택해 .mmbackup 파일을 만드세요.",
                        }
                    ),
                    text(
                        "Send the file to this computer.",
                        "Sende die Datei an diesen Computer.",
                        "Envía el archivo a esta computadora.",
                        "Envoyez le fichier sur cet ordinateur.",
                        "Envie o arquivo para este computador.",
                        {
                            it: "Invia il file a questo computer.",
                            nl: "Stuur het bestand naar deze computer.",
                            ja: "ファイルをこのコンピューターに送ります。",
                            ko: "파일을 이 컴퓨터로 보내세요.",
                        }
                    ),
                ],
                items: [
                    text(
                        "Entries and transfers",
                        "Einträge und Umbuchungen",
                        "Movimientos y transferencias",
                        "Opérations et virements",
                        "Lançamentos e transferências",
                        {
                            it: "Movimenti e trasferimenti",
                            nl: "Transacties en overboekingen",
                            ja: "記録と振替",
                            ko: "기록과 이체",
                            "pt-PT": "Registos e transferências",
                        }
                    ),
                    text(
                        "Accounts and balances",
                        "Konten und Kontostände",
                        "Cuentas y saldos",
                        "Comptes et soldes",
                        "Contas e saldos",
                        { it: "Conti e saldi", nl: "Rekeningen en saldo's", ja: "口座と残高", ko: "계좌와 잔액" }
                    ),
                    text("Categories", "Kategorien", "Categorías", "Catégories", "Categorias", {
                        it: "Categorie",
                        nl: "Categorieën",
                        ja: "カテゴリ",
                        ko: "카테고리",
                    }),
                    text(
                        "Monthly budgets",
                        "Monatliche Budgets",
                        "Presupuestos mensuales",
                        "Budgets mensuels",
                        "Orçamentos mensais",
                        { it: "Budget mensili", nl: "Maandbudgetten", ja: "月ごとの予算", ko: "월별 예산" }
                    ),
                    text(
                        "Currencies and rates",
                        "Währungen und Kurse",
                        "Monedas y tasas",
                        "Devises et taux",
                        "Moedas e taxas",
                        {
                            "es-ES": "Monedas y Tipos de cambio",
                            it: "Valute e tassi",
                            nl: "Valuta en koersen",
                            ja: "通貨とレート",
                            ko: "통화와 환율",
                        }
                    ),
                ],
            },
            bluecoins: {
                title: text(
                    "Back up Bluecoins",
                    "Bluecoins sichern",
                    "Respalda Bluecoins",
                    "Sauvegardez Bluecoins",
                    "Faça backup do Bluecoins",
                    {
                        "es-ES": "Primero haz una copia de Bluecoins",
                        it: "Esegui il backup di Bluecoins",
                        nl: "Maak een back-up van Bluecoins",
                        ja: "Bluecoinsをバックアップ",
                        ko: "Bluecoins 백업하기",
                    }
                ),
                choose: text(
                    "Choose file",
                    "Datei auswählen",
                    "Elegir archivo",
                    "Choisir un fichier",
                    "Escolher arquivo",
                    { it: "Scegli file", nl: "Bestand kiezen", ja: "ファイルを選ぶ", ko: "파일 선택" }
                ),
                drop: text(
                    "Drop the backup here",
                    "Lege die Sicherung hier ab",
                    "Suelta la copia aquí",
                    "Déposez la sauvegarde ici",
                    "Solte a cópia aqui",
                    {
                        it: "Trascina qui il backup",
                        nl: "Zet de back-up hier neer",
                        ja: "バックアップをここにドロップ",
                        ko: "백업을 여기에 놓으세요",
                    }
                ),
                release: text(
                    "Release to read the backup",
                    "Loslassen, um die Sicherung zu lesen",
                    "Suelta para leer la copia",
                    "Relâchez pour lire la sauvegarde",
                    "Solte para ler a cópia",
                    {
                        it: "Rilascia per leggere il backup",
                        nl: "Laat los om de back-up te lezen",
                        ja: "離してバックアップを読み取る",
                        ko: "놓으면 백업을 읽어요",
                    }
                ),
                steps: [
                    text(
                        "Open Settings › Data Management › Phone Storage.",
                        "In Bluecoins, öffne Einstellungen › Datenmanagement › Telefonspeicher.",
                        "En Bluecoins, abre Ajustes › Gestión de datos › Almacenamiento del teléfono.",
                        "Dans Bluecoins, ouvrez Paramètres › Gestion des données › Stockage du téléphone.",
                        "No Bluecoins, abra Configurações › Gestão de Dados › Armazenamento do Telefone.",
                        {
                            "es-ES": "En Bluecoins, abre Ajustes › Gestión de datos › Almacenamiento del teléfono.",
                            it: "In Bluecoins, apri Impostazioni › Gestione dati › Memoria del telefono.",
                            nl: "Open in Bluecoins Instellingen › Gegevensbeheer › Telefoonopslag.",
                            ja: "Bluecoinsで設定 › データ管理 › 端末ストレージを開きます。",
                            ko: "Bluecoins에서 설정 › 데이터 관리 › 휴대폰 저장 공간을 엽니다.",
                        }
                    ),
                    text(
                        "Back up your data to the phone.",
                        "Sichere deine Daten auf dem Telefon.",
                        "Haz una copia de seguridad en el teléfono.",
                        "Sauvegardez vos données sur le téléphone.",
                        "Faça uma cópia de segurança no telefone.",
                        {
                            "es-ES": "Haz una copia de seguridad en el teléfono.",
                            it: "Salva i tuoi dati sul telefono.",
                            nl: "Maak een back-up van je gegevens op de telefoon.",
                            ja: "データを端末にバックアップします。",
                            ko: "데이터를 휴대폰에 백업합니다.",
                        }
                    ),
                    text(
                        "Find the .fydb file in Downloads › Bluecoins.",
                        "Finde die .fydb-Datei in Downloads › Bluecoins.",
                        "Encuentra el archivo .fydb en Descargas › Bluecoins.",
                        "Trouvez le fichier .fydb dans Téléchargements › Bluecoins.",
                        "Encontre o arquivo .fydb em Downloads › Bluecoins.",
                        {
                            it: "Trova il file .fydb in Download › Bluecoins.",
                            nl: "Vind het .fydb-bestand in Downloads › Bluecoins.",
                            ja: "Downloads › Bluecoinsにある.fydbファイルを見つけます。",
                            ko: "Downloads › Bluecoins에서 .fydb 파일을 찾으세요.",
                        }
                    ),
                ],
                items: [
                    text(
                        "Entries and transfers",
                        "Einträge und Umbuchungen",
                        "Movimientos y transferencias",
                        "Opérations et virements",
                        "Lançamentos e transferências",
                        {
                            it: "Movimenti e trasferimenti",
                            nl: "Transacties en overboekingen",
                            ja: "記録と振替",
                            ko: "기록과 이체",
                            "pt-PT": "Registos e transferências",
                        }
                    ),
                    text(
                        "Accounts and balances",
                        "Konten und Kontostände",
                        "Cuentas y saldos",
                        "Comptes et soldes",
                        "Contas e saldos",
                        { it: "Conti e saldi", nl: "Rekeningen en saldo's", ja: "口座と残高", ko: "계좌와 잔액" }
                    ),
                    text("Categories", "Kategorien", "Categorías", "Catégories", "Categorias", {
                        it: "Categorie",
                        nl: "Categorieën",
                        ja: "カテゴリ",
                        ko: "카테고리",
                    }),
                    text(
                        "Currencies and rates",
                        "Währungen und Kurse",
                        "Monedas y tasas",
                        "Devises et taux",
                        "Moedas e taxas",
                        {
                            "es-ES": "Monedas y Tipos de cambio",
                            it: "Valute e tassi",
                            nl: "Valuta en koersen",
                            ja: "通貨とレート",
                            ko: "통화와 환율",
                        }
                    ),
                ],
            },
            tuCaja: {
                title: text(
                    "Export from Tu Caja",
                    "Aus Tu Caja exportieren",
                    "Exporta desde Tu Caja",
                    "Exporter depuis Tu Caja",
                    "Exportar do Tu Caja",
                    {
                        it: "Esporta da Tu Caja",
                        nl: "Exporteer uit Tu Caja",
                        ja: "Tu Cajaからエクスポート",
                        ko: "Tu Caja에서 내보내기",
                    }
                ),
                choose: text(
                    "Choose file",
                    "Datei auswählen",
                    "Elegir archivo",
                    "Choisir un fichier",
                    "Escolher arquivo",
                    { it: "Scegli file", nl: "Bestand kiezen", ja: "ファイルを選ぶ", ko: "파일 선택" }
                ),
                drop: text(
                    "Drop the export here",
                    "Lege den Export hier ab",
                    "Suelta la exportación aquí",
                    "Déposez l'export ici",
                    "Solte a exportação aqui",
                    {
                        it: "Trascina qui l'esportazione",
                        nl: "Zet de export hier neer",
                        ja: "エクスポートをここにドロップ",
                        ko: "내보낸 파일을 여기에 놓으세요",
                    }
                ),
                release: text(
                    "Release to read the export",
                    "Loslassen, um den Export zu lesen",
                    "Suelta para leer la exportación",
                    "Relâchez pour lire l'export",
                    "Solte para ler a exportação",
                    {
                        it: "Rilascia per leggere l'esportazione",
                        nl: "Laat los om de export te lezen",
                        ja: "離してエクスポートを読み取る",
                        ko: "놓으면 내보내기 파일을 읽어요",
                    }
                ),
                steps: [
                    text(
                        "Open Export transactions in Tu Caja.",
                        "Öffne in Tu Caja den Punkt Transaktionen exportieren.",
                        "En Tu Caja, abre Exportar transacciones.",
                        "Dans Tu Caja, ouvrez Export des transactions.",
                        "No Tu Caja, abra Exportar transações.",
                        {
                            it: "In Tu Caja, apri Esporta transazioni.",
                            nl: "Open in Tu Caja de optie Transacties exporteren.",
                            ja: "Tu Cajaで取引のエクスポートを開きます。",
                            ko: "Tu Caja에서 거래 내보내기를 여세요.",
                        }
                    ),
                    text(
                        "Choose all dates and export to Excel.",
                        "Wähle alle Daten und exportiere als Excel.",
                        "Elige todas las fechas y expórtalo en Excel.",
                        "Choisissez toutes les dates et exportez-le en Excel.",
                        "Escolha todas as datas e exporte em Excel.",
                        {
                            it: "Scegli tutte le date ed esporta in Excel.",
                            nl: "Kies alle datums en exporteer als Excel.",
                            ja: "すべての日付を選び、Excelで書き出します。",
                            ko: "모든 날짜를 고르고 Excel로 내보내세요.",
                        }
                    ),
                    text(
                        "Save transacciones.xlsx on this computer.",
                        "Speichere transacciones.xlsx auf diesem Computer.",
                        "Guarda transacciones.xlsx en esta computadora.",
                        "Enregistrez transacciones.xlsx sur cet ordinateur.",
                        "Salve transacciones.xlsx neste computador.",
                        {
                            it: "Salva transacciones.xlsx su questo computer.",
                            nl: "Sla transacciones.xlsx op deze computer op.",
                            ja: "transacciones.xlsxをこのコンピューターに保存します。",
                            ko: "transacciones.xlsx를 이 컴퓨터에 저장하세요.",
                        }
                    ),
                ],
                items: [
                    text(
                        "Entries and transfers",
                        "Einträge und Umbuchungen",
                        "Movimientos y transferencias",
                        "Opérations et virements",
                        "Lançamentos e transferências",
                        {
                            it: "Movimenti e trasferimenti",
                            nl: "Transacties en overboekingen",
                            ja: "記録と振替",
                            ko: "기록과 이체",
                            "pt-PT": "Registos e transferências",
                        }
                    ),
                    text("Accounts", "Konten", "Cuentas", "Comptes", "Contas", {
                        it: "Conti",
                        nl: "Rekeningen",
                        ja: "口座",
                        ko: "계좌",
                    }),
                    text("Categories", "Kategorien", "Categorías", "Catégories", "Categorias", {
                        it: "Categorie",
                        nl: "Categorieën",
                        ja: "カテゴリ",
                        ko: "카테고리",
                    }),
                    text("Currencies", "Währungen", "Monedas", "Devises", "Moedas", {
                        it: "Valute",
                        nl: "Valuta",
                        ja: "通貨",
                        ko: "통화",
                    }),
                ],
            },
            moneyPro: {
                title: text(
                    "Export from Money Pro",
                    "Aus Money Pro exportieren",
                    "Exporta desde Money Pro",
                    "Exporter depuis Money Pro",
                    "Exportar do Money Pro",
                    {
                        it: "Esporta da Money Pro",
                        nl: "Exporteer uit Money Pro",
                        ja: "Money Proからエクスポート",
                        ko: "Money Pro에서 내보내기",
                    }
                ),
                choose: text(
                    "Choose file",
                    "Datei auswählen",
                    "Elegir archivo",
                    "Choisir un fichier",
                    "Escolher arquivo",
                    { it: "Scegli file", nl: "Bestand kiezen", ja: "ファイルを選ぶ", ko: "파일 선택" }
                ),
                drop: text(
                    "Drop the report here",
                    "Lege den Bericht hier ab",
                    "Suelta el reporte aquí",
                    "Déposez le rapport ici",
                    "Solte o relatório aqui",
                    {
                        it: "Trascina qui il report",
                        nl: "Zet het rapport hier neer",
                        ja: "レポートをここにドロップ",
                        ko: "보고서를 여기에 놓으세요",
                    }
                ),
                release: text(
                    "Release to read the report",
                    "Loslassen, um den Bericht zu lesen",
                    "Suelta para leer el informe",
                    "Relâchez pour lire le rapport",
                    "Solte para ler o relatório",
                    {
                        it: "Rilascia per leggere il report",
                        nl: "Laat los om het rapport te lezen",
                        ja: "離してレポートを読み取る",
                        ko: "놓으면 보고서를 읽어요",
                    }
                ),
                steps: [
                    text(
                        "Open Reports › Transactions in Money Pro.",
                        "Öffne in Money Pro Berichte und wähle Transaktionen.",
                        "En Money Pro, abre Informes y elige Transacciones.",
                        "Dans Money Pro, ouvrez Rapports et choisissez Transactions.",
                        "No Money Pro, abra Relatórios e escolha Transações.",
                        {
                            it: "In Money Pro, apri Report e scegli Transazioni.",
                            nl: "Open in Money Pro Rapporten en kies Transacties.",
                            ja: "Money Proでレポートを開き、取引を選びます。",
                            ko: "Money Pro에서 보고서를 열고 거래를 선택하세요.",
                        }
                    ),
                    text(
                        "Choose all dates and export as a PDF.",
                        "Wähle alle Daten und exportiere sie als PDF.",
                        "Elige todas las fechas y expórtalo en PDF.",
                        "Choisissez toutes les dates et exportez-le en PDF.",
                        "Escolha todas as datas e exporte em PDF.",
                        {
                            it: "Scegli tutte le date ed esporta in PDF.",
                            nl: "Kies alle datums en exporteer als pdf.",
                            ja: "すべての日付を選び、PDFで書き出します。",
                            ko: "모든 날짜를 고르고 PDF로 내보내세요.",
                        }
                    ),
                    text(
                        "Save the report on this computer.",
                        "Speichere die Datei und wähle sie unten aus.",
                        "Guarda el archivo y selecciónalo abajo.",
                        "Enregistrez le fichier et choisissez-le ci-dessous.",
                        "Salve o arquivo e escolha-o abaixo.",
                        {
                            it: "Salva il file e sceglilo qui sotto.",
                            nl: "Sla het bestand op en kies het hieronder.",
                            ja: "ファイルを保存し、下から選んでください。",
                            ko: "파일을 저장한 뒤 아래에서 선택하세요.",
                        }
                    ),
                ],
                items: [
                    text(
                        "Entries and transfers",
                        "Einträge und Umbuchungen",
                        "Movimientos y transferencias",
                        "Opérations et virements",
                        "Lançamentos e transferências",
                        {
                            it: "Movimenti e trasferimenti",
                            nl: "Transacties en overboekingen",
                            ja: "記録と振替",
                            ko: "기록과 이체",
                            "pt-PT": "Registos e transferências",
                        }
                    ),
                    text("Accounts", "Konten", "Cuentas", "Comptes", "Contas", {
                        it: "Conti",
                        nl: "Rekeningen",
                        ja: "口座",
                        ko: "계좌",
                    }),
                    text("Categories", "Kategorien", "Categorías", "Catégories", "Categorias", {
                        it: "Categorie",
                        nl: "Categorieën",
                        ja: "カテゴリ",
                        ko: "카테고리",
                    }),
                    text("Currencies", "Währungen", "Monedas", "Devises", "Moedas", {
                        it: "Valute",
                        nl: "Valuta",
                        ja: "通貨",
                        ko: "통화",
                    }),
                ],
            },
        },
        reading: {
            title: text(
                "Reading {app}…",
                "{app} wird gelesen…",
                "Leyendo {app}…",
                "Lecture de {app}…",
                "Lendo {app}…",
                { it: "Lettura di {app}…", nl: "{app} lezen…", ja: "{app}を読み込み中…", ko: "{app} 읽는 중…" }
            ),
            local: text(
                "Read on this device",
                "Auf diesem Gerät gelesen",
                "Se lee en este dispositivo",
                "Lu sur cet appareil",
                "Lido neste dispositivo",
                {
                    it: "Letto su questo dispositivo",
                    nl: "Op dit apparaat gelezen",
                    ja: "このデバイスで読み取り",
                    ko: "이 기기에서 읽음",
                }
            ),
            next: text("Up next", "Als Nächstes", "A continuación", "Ensuite", "A seguir", {
                it: "Prossimo",
                nl: "Hierna",
                ja: "次に",
                ko: "다음",
            }),
            nextBody: text(
                "Check accounts, categories and balances before anything is written.",
                "Prüfe Konten, Kategorien und Salden, bevor etwas geschrieben wird.",
                "Revisa cuentas, categorías y saldos antes de escribir nada.",
                "Vérifiez les comptes, catégories et soldes avant toute écriture.",
                "Confira contas, categorias e saldos antes de gravar qualquer coisa.",
                {
                    it: "Controlla conti, categorie e saldi prima di scrivere qualsiasi cosa.",
                    nl: "Controleer rekeningen, categorieën en saldi voordat er iets wordt opgeslagen.",
                    ja: "書き込む前に口座、カテゴリ、残高を確認します。",
                    ko: "기록하기 전에 계좌, 카테고리, 잔액을 확인하세요.",
                    "pt-PT": "Confere contas, categorias e saldos antes de gravar qualquer coisa.",
                }
            ),
        },
        wrong: {
            title: text(
                "Choose a different file",
                "Andere Datei wählen",
                "Elegir otro archivo",
                "Choisir un autre fichier",
                "Escolher outro arquivo",
                {
                    it: "Scegli un altro file",
                    nl: "Kies een ander bestand",
                    ja: "別のファイルを選ぶ",
                    ko: "다른 파일 선택",
                    "pt-PT": "Escolher outro ficheiro",
                }
            ),
            chooseOther: text(
                "Choose a different file",
                "Andere Datei wählen",
                "Elegir otro archivo",
                "Choisir un autre fichier",
                "Escolher outro arquivo",
                {
                    it: "Scegli un altro file",
                    nl: "Kies een ander bestand",
                    ja: "別のファイルを選ぶ",
                    ko: "다른 파일 선택",
                    "pt-PT": "Escolher outro ficheiro",
                }
            ),
            notRead: text("Not read", "Nicht gelesen", "Sin leer", "Non lu", "Não lido", {
                it: "Non letto",
                nl: "Niet gelezen",
                ja: "未読み取り",
                ko: "읽지 않음",
            }),
            bluecoinsTitle: text(
                "This isn't a Bluecoins backup",
                "Das ist keine Bluecoins-Sicherung",
                "Esto no es una copia de Bluecoins",
                "Ce n'est pas une sauvegarde Bluecoins",
                "Isto não é um backup do Bluecoins",
                {
                    it: "Questo non è un backup di Bluecoins",
                    nl: "Dit is geen Bluecoins-back-up",
                    ja: "これはBluecoinsのバックアップではありません",
                    ko: "Bluecoins 백업이 아니에요",
                    "pt-PT": "Isto não é uma cópia do Bluecoins",
                }
            ),
            bluecoinsBody: text(
                "Use the original .fydb file from Bluecoins.",
                "Verwende die ursprüngliche .fydb-Datei von Bluecoins.",
                "Usa el archivo .fydb original de Bluecoins.",
                "Utilisez le fichier .fydb d'origine de Bluecoins.",
                "Use o arquivo .fydb original do Bluecoins.",
                {
                    it: "Usa il file .fydb originale di Bluecoins.",
                    nl: "Gebruik het originele .fydb-bestand van Bluecoins.",
                    ja: "Bluecoinsの元の.fydbファイルを使ってください。",
                    ko: "Bluecoins의 원본 .fydb 파일을 사용하세요.",
                    "pt-PT":
                        "No Bluecoins, abra Configurações › Gestão de Dados › Armazenamento do Telefone, faça uma nova cópia e escolha esse ficheiro .fydb.",
                }
            ),
            tuCajaTitle: text(
                "This isn't a Tu Caja export",
                "Das ist kein Tu Caja-Export",
                "Esta no es una exportación de Tu Caja",
                "Ce n'est pas un export Tu Caja",
                "Esta não é uma exportação do Tu Caja",
                {
                    it: "Non è un'esportazione di Tu Caja",
                    nl: "Dit is geen Tu Caja-export",
                    ja: "Tu Cajaのエクスポートではありません",
                    ko: "Tu Caja 내보내기 파일이 아니에요",
                }
            ),
            tuCajaBody: text(
                "Use the original .xlsx file from Tu Caja.",
                "Verwende die ursprüngliche .xlsx-Datei von Tu Caja.",
                "Usa el archivo .xlsx original de Tu Caja.",
                "Utilisez le fichier .xlsx d'origine de Tu Caja.",
                "Use o arquivo .xlsx original do Tu Caja.",
                {
                    it: "Usa il file .xlsx originale di Tu Caja.",
                    nl: "Gebruik het originele .xlsx-bestand van Tu Caja.",
                    ja: "Tu Cajaの元の.xlsxファイルを使ってください。",
                    ko: "Tu Caja의 원본 .xlsx 파일을 사용하세요.",
                }
            ),
            moneyProTitle: text(
                "This isn't a Money Pro report",
                "Das ist kein Money-Pro-Bericht",
                "Esto no es un reporte de Money Pro",
                "Ce n'est pas un rapport Money Pro",
                "Isto não é um relatório do Money Pro",
                {
                    it: "Questo non è un report di Money Pro",
                    nl: "Dit is geen Money Pro-rapport",
                    ja: "これはMoney Proのレポートではありません",
                    ko: "Money Pro 보고서가 아니에요",
                }
            ),
            moneyProBody: text(
                "Use the original .pdf file from Money Pro.",
                "Verwende die ursprüngliche .pdf-Datei von Money Pro.",
                "Usa el archivo .pdf original de Money Pro.",
                "Utilisez le fichier .pdf d'origine de Money Pro.",
                "Use o arquivo .pdf original do Money Pro.",
                {
                    it: "Usa il file .pdf originale di Money Pro.",
                    nl: "Gebruik het originele .pdf-bestand van Money Pro.",
                    ja: "Money Proの元の.pdfファイルを使ってください。",
                    ko: "Money Pro의 원본 .pdf 파일을 사용하세요.",
                }
            ),
            moneyManagerTitle: text(
                "This isn't a Money Manager backup",
                "Das ist kein Money-Manager-Backup",
                "Esto no es un respaldo de Money Manager",
                "Ce n'est pas une sauvegarde Money Manager",
                "Este não é um backup do Money Manager",
                {
                    it: "Questo non è un backup di Money Manager",
                    nl: "Dit is geen back-up van Money Manager",
                    ja: "Money Managerのバックアップではありません",
                    ko: "Money Manager 백업이 아니에요",
                }
            ),
            moneyManagerBody: text(
                "Use the original .mmbackup file from Money Manager.",
                "Verwende die ursprüngliche .mmbackup-Datei von Money Manager.",
                "Usa el archivo .mmbackup original de Money Manager.",
                "Utilisez le fichier .mmbackup d'origine de Money Manager.",
                "Use o arquivo .mmbackup original do Money Manager.",
                {
                    it: "Usa il file .mmbackup originale di Money Manager.",
                    nl: "Gebruik het originele .mmbackup-bestand van Money Manager.",
                    ja: "Money Managerの元の.mmbackupファイルを使ってください。",
                    ko: "Money Manager의 원본 .mmbackup 파일을 사용하세요.",
                    "pt-PT": "O Outlayr lê o ficheiro .mmbackup criado pelo Money Manager da Orange Dog.",
                }
            ),
            realbyteTitle: text(
                "This is a Realbyte backup",
                "Das ist eine Realbyte-Sicherung",
                "Esta es una copia de Realbyte",
                "Ceci est une sauvegarde Realbyte",
                "Esta é uma cópia do Realbyte",
                {
                    it: "Questo è un backup di Realbyte",
                    nl: "Dit is een Realbyte-back-up",
                    ja: "これはRealbyteのバックアップです",
                    ko: "Realbyte 백업이에요",
                    "pt-PT": "Esta cópia é de outro Money Manager",
                }
            ),
            realbyteBody: text(
                "Only Money Manager by Orange Dog is supported.",
                "Nur Money Manager von Orange Dog wird unterstützt.",
                "Solo se admite Money Manager de Orange Dog.",
                "Seul Money Manager par Orange Dog est pris en charge.",
                "Só o Money Manager da Orange Dog é compatível.",
                {
                    it: "È supportato solo Money Manager di Orange Dog.",
                    nl: "Alleen Money Manager van Orange Dog wordt ondersteund.",
                    ja: "Money Manager by Orange Dogのみ対応しています。",
                    ko: "Money Manager by Orange Dog만 지원해요.",
                    "pt-PT": "Vem do Money Manager da Realbyte. O Outlayr lê cópias do Money Manager da Orange Dog.",
                }
            ),
            newerTitle: text(
                "This backup is from a newer version",
                "Dieses Backup stammt von einer neueren Version",
                "Este respaldo es de una versión más nueva",
                "Cette sauvegarde vient d'une version plus récente",
                "Este backup é de uma versão mais nova",
                {
                    it: "Questo backup proviene da una versione più recente",
                    nl: "Deze back-up komt van een nieuwere versie",
                    ja: "このバックアップは新しいバージョンのものです",
                    ko: "이 백업은 더 최신 버전에서 만들어졌어요",
                }
            ),
            newerBody: text(
                "Reload Outlayr, then retry.",
                "Lade Outlayr neu und versuche es dann erneut.",
                "Recarga Outlayr y vuelve a intentarlo.",
                "Rechargez Outlayr, puis réessayez.",
                "Recarregue o Outlayr e tente novamente.",
                {
                    it: "Ricarica Outlayr e riprova.",
                    nl: "Herlaad Outlayr en probeer het opnieuw.",
                    ja: "Outlayrを再読み込みしてから再試行してください。",
                    ko: "Outlayr를 새로고침한 뒤 다시 시도하세요.",
                }
            ),
            damagedTitle: text(
                "This backup can't be read",
                "Dieses Backup kann nicht gelesen werden",
                "Este respaldo no se puede leer",
                "Cette sauvegarde est illisible",
                "Este backup não pode ser lido",
                {
                    it: "Impossibile leggere questo backup",
                    nl: "Deze back-up kan niet worden gelezen",
                    ja: "このバックアップは読み取れません",
                    ko: "이 백업을 읽을 수 없어요",
                }
            ),
            damagedBody: text(
                "Choose a fresh export.",
                "Wähle einen neuen Export.",
                "Elige una exportación nueva.",
                "Choisissez un export récent.",
                "Escolha uma exportação nova.",
                {
                    it: "Scegli un'esportazione recente.",
                    nl: "Kies een nieuwe export.",
                    ja: "新しいエクスポートを選んでください。",
                    ko: "새 내보내기 파일을 선택하세요.",
                }
            ),
            tuCajaDamagedTitle: text(
                "This export can't be read",
                "Dieser Export kann nicht gelesen werden",
                "Esta exportación no se puede leer",
                "Cet export est illisible",
                "Não é possível ler esta exportação",
                {
                    it: "Impossibile leggere questa esportazione",
                    nl: "Deze export kan niet worden gelezen",
                    ja: "このエクスポートは読み取れません",
                    ko: "이 내보내기 파일을 읽을 수 없어요",
                }
            ),
            moneyProDamagedTitle: text(
                "This report can't be read",
                "Dieser Bericht kann nicht gelesen werden",
                "Este informe no se puede leer",
                "Ce rapport est illisible",
                "Não é possível ler este relatório",
                {
                    it: "Impossibile leggere questo report",
                    nl: "Dit rapport kan niet worden gelezen",
                    ja: "このレポートは読み取れません",
                    ko: "이 보고서를 읽을 수 없어요",
                }
            ),
            moneyProDamagedBody: text(
                "Export Transactions as a PDF in Money Pro.",
                "Exportiere Transaktionen in Money Pro als PDF.",
                "Exporta Transacciones como PDF en Money Pro.",
                "Exportez Transactions en PDF dans Money Pro.",
                "Exporte Transações como PDF no Money Pro.",
                {
                    it: "Esporta Transazioni come PDF in Money Pro.",
                    nl: "Exporteer Transacties als PDF in Money Pro.",
                    ja: "Money Proで取引をPDFとしてエクスポートしてください。",
                    ko: "Money Pro에서 거래 내역을 PDF로 내보내세요.",
                }
            ),
        },
        overview: {
            comingOver: text(
                "Coming over",
                "Wird übernommen",
                "Lo que se importa",
                "Ce qui est importé",
                "O que vem junto",
                { it: "Cosa verrà importato", nl: "Wat er meekomt", ja: "取り込まれる内容", ko: "가져올 내용" }
            ),
            accounts: text("Accounts", "Konten", "Cuentas", "Comptes", "Contas", {
                it: "Conti",
                nl: "Rekeningen",
                ja: "口座",
                ko: "계좌",
            }),
            accountsOpen: text("{open} open", "{open} offen", "{open} abiertas", "{open} ouvertes", "{open} abertas", {
                it: "{open} aperte",
                nl: "{open} open",
                ja: "{open}件表示",
                ko: "{open}개 활성",
            }),
            accountsOpenHidden: text(
                "{open} open, {hidden} hidden",
                "{open} offen, {hidden} ausgeblendet",
                "{open} abiertas, {hidden} ocultas",
                "{open} ouverts, {hidden} masqués",
                "{open} abertas, {hidden} ocultas",
                {
                    it: "{open} aperti, {hidden} nascosti",
                    nl: "{open} open, {hidden} verborgen",
                    ja: "表示中{open}件、非表示{hidden}件",
                    ko: "표시 {open}개, 숨김 {hidden}개",
                }
            ),
            accountsNeedCurrencyOne: text(
                "{n} needs a currency",
                "{n} braucht eine Währung",
                "{n} necesita una moneda",
                "{n} a besoin d'une devise",
                "{n} precisa de uma moeda",
                {
                    it: "{n} richiede una valuta",
                    nl: "{n} heeft een valuta nodig",
                    ja: "{n}件は通貨が必要です",
                    ko: "{n}개에 통화가 필요해요",
                }
            ),
            accountsNeedCurrencyOther: text(
                "{n} need a currency",
                "{n} brauchen eine Währung",
                "{n} necesitan una moneda",
                "{n} ont besoin d'une devise",
                "{n} precisam de uma moeda",
                {
                    it: "{n} richiedono una valuta",
                    nl: "{n} hebben een valuta nodig",
                    ja: "{n}件は通貨が必要です",
                    ko: "{n}개에 통화가 필요해요",
                }
            ),
            categories: text("Categories", "Kategorien", "Categorías", "Catégories", "Categorias", {
                it: "Categorie",
                nl: "Categorieën",
                ja: "カテゴリ",
                ko: "카테고리",
            }),
            categoriesDetail: text(
                "{matched} matched · {created} new",
                "{matched} zugeordnet, {created} neu",
                "{matched} emparejadas, {created} nuevas",
                "{matched} associées, {created} nouvelles",
                "{matched} associadas, {created} novas",
                {
                    it: "{matched} abbinati, {created} nuovi",
                    nl: "{matched} gekoppeld, {created} nieuw",
                    ja: "一致{matched}件、新規{created}件",
                    ko: "일치 {matched}개, 새 항목 {created}개",
                }
            ),
            budgets: text(
                "Monthly budgets",
                "Monatliche Budgets",
                "Presupuestos mensuales",
                "Budgets mensuels",
                "Orçamentos mensais",
                { it: "Budget mensili", nl: "Maandbudgetten", ja: "月ごとの予算", ko: "월별 예산" }
            ),
            budgetsDetail: text(
                "Start this month",
                "Beginnt diesen Monat",
                "Empieza este mes",
                "Commence ce mois-ci",
                "Começa neste mês",
                { it: "Inizia questo mese", nl: "Begint deze maand", ja: "今月から開始", ko: "이번 달 시작" }
            ),
            balances: text("Balances", "Kontostände", "Saldos", "Soldes des comptes", "Saldos", {
                it: "Saldi",
                nl: "Saldo's",
                ja: "残高",
                ko: "잔액",
            }),
            balanceDetail: text(
                "Compared with {app}",
                "Verglichen mit {app}",
                "Comparado con {app}",
                "Comparé à {app}",
                "Comparado com {app}",
                { it: "Confrontato con {app}", nl: "Vergeleken met {app}", ja: "{app}と比較", ko: "{app}와 비교" }
            ),
            balanceMatch: text(
                "{n} of {total} match",
                "{n} von {total} stimmen",
                "{n} de {total} coinciden",
                "{n} sur {total} correspondent",
                "{n} de {total} coincidem",
                {
                    it: "{n} su {total} corrispondono",
                    nl: "{n} van {total} kloppen",
                    ja: "{n}/{total}件が一致",
                    ko: "{total}개 중 {n}개 일치",
                }
            ),
            currency: text("Currency", "Währung", "Moneda", "Devise", "Moeda", {
                it: "Valuta",
                nl: "Valuta",
                ja: "通貨",
                ko: "통화",
            }),
            currencies: text("Currencies", "Währungen", "Monedas", "Devises", "Moedas", {
                it: "Valute",
                nl: "Valuta",
                ja: "通貨",
                ko: "통화",
            }),
            currenciesDetail: text(
                "{list} at {app}'s rates",
                "{list} zu den Kursen von {app}",
                "{list} a las tasas de {app}",
                "{list} aux taux de {app}",
                "{list} nas taxas do {app}",
                {
                    "es-ES": "{list} a las Tipos de cambio de {app}",
                    it: "{list} ai tassi di {app}",
                    nl: "{list} tegen de koersen van {app}",
                    ja: "{app}のレートで{list}",
                    ko: "{app} 환율로 {list}",
                }
            ),
            range: text("{from} to {to}", "{from} nach {to}", "{from} a {to}", "{from} à {to}", "{from} a {to}", {
                it: "Da {from} a {to}",
                nl: "{from} naar {to}",
                ja: "{from}から{to}",
                ko: "{from}에서 {to}(으)로",
            }),
            starting: text("Starting from", "Ab", "Empezando desde", "À partir de", "Começando de", {
                it: "Si parte da",
                nl: "Beginnend bij",
                ja: "開始日",
                ko: "시작 시점",
                "pt-PT": "A começar de",
            }),
            startingAll: text(
                "Everything in the backup",
                "Alles im Backup",
                "Todo lo del respaldo",
                "Tout le contenu de la sauvegarde",
                "Tudo do backup",
                {
                    it: "Tutto quello che c'è nel backup",
                    nl: "Alles in de back-up",
                    ja: "バックアップの全件",
                    ko: "백업에 있는 모든 항목",
                }
            ),
            noOverlapDetail: text(
                "No dates overlap.",
                "Keine Daten überschneiden sich.",
                "No hay fechas que coincidan.",
                "Aucune date ne se chevauche.",
                "Nenhuma data se sobrepõe.",
                {
                    it: "Nessuna data si sovrappone.",
                    nl: "Geen datums overlappen.",
                    ja: "日付の重複はありません。",
                    ko: "겹치는 날짜가 없어요.",
                }
            ),
            matchesCount: text(
                "{n} matches",
                "{n} Treffer",
                "{n} coincidencias",
                "{n} correspondances",
                "{n} correspondências",
                { it: "{n} corrispondenze", nl: "{n} overeenkomsten", ja: "{n}件一致", ko: "{n}개 일치" }
            ),
            pendingCurrency: text(
                "Pending currency",
                "Währung ausstehend",
                "Moneda pendiente",
                "Devise en attente",
                "Moeda pendente",
                { it: "Valuta in attesa", nl: "Valuta in afwachting", ja: "通貨待ち", ko: "통화 대기 중" }
            ),
            needs: text(
                "Needs a look",
                "Braucht einen Blick",
                "Requiere atención",
                "À vérifier",
                "Precisa de atenção",
                { it: "Da controllare", nl: "Even bekijken", ja: "要確認", ko: "확인 필요" }
            ),
            noCategory: text("No category", "Keine Kategorie", "Sin categoría", "Sans catégorie", "Sem categoria", {
                it: "Nessuna categoria",
                nl: "Geen categorie",
                ja: "カテゴリなし",
                ko: "카테고리 없음",
            }),
            entries: text("{n} entries", "{n} Einträge", "{n} movimientos", "{n} opérations", "{n} lançamentos", {
                it: "{n} movimenti",
                nl: "{n} transacties",
                ja: "{n}件の記録",
                ko: "기록 {n}건",
                "pt-PT": "{n} registos",
            }),
            entriesOne: text("1 entry", "1 Eintrag", "1 movimiento", "1 opération", "1 lançamento", {
                it: "1 movimento",
                nl: "1 transactie",
                ja: "1件の記録",
                ko: "기록 1건",
                "pt-PT": "1 registo",
            }),
            pairsOne: text(
                "1 pair looks like a transfer",
                "1 Paar sieht wie eine Überweisung aus",
                "1 par parece una transferencia",
                "1 paire ressemble à un transfert",
                "1 par parece uma transferência",
                {
                    it: "1 coppia sembra un trasferimento",
                    nl: "1 paar lijkt op een overboeking",
                    ja: "1組が振替のようです",
                    ko: "1쌍이 이체처럼 보여요",
                }
            ),
            pairsOther: text(
                "{n} pairs look like transfers",
                "{n} Paare sehen wie Überweisungen aus",
                "{n} pares parecen transferencias",
                "{n} paires ressemblent à des transferts",
                "{n} pares parecem transferências",
                {
                    it: "{n} coppie sembrano trasferimenti",
                    nl: "{n} paren lijken op overboekingen",
                    ja: "{n}組が振替のようです",
                    ko: "{n}쌍이 이체처럼 보여요",
                }
            ),
            offOne: text(
                "{name} is {amount} off",
                "{name} weicht um {amount} ab",
                "{name} difiere en {amount}",
                "{name} diffère de {amount}",
                "{name} está {amount} fora",
                {
                    it: "{name} differisce di {amount}",
                    nl: "{name} wijkt {amount} af",
                    ja: "{name}は{amount}ずれています",
                    ko: "{name}이(가) {amount} 차이 나요",
                }
            ),
            offOneDetail: text(
                "Review the opening balance.",
                "Prüfe den Eröffnungssaldo.",
                "Revisa el saldo inicial.",
                "Vérifiez le solde d'ouverture.",
                "Revise o saldo inicial.",
                {
                    it: "Controlla il saldo iniziale.",
                    nl: "Controleer het beginsaldo.",
                    ja: "開始残高を確認してください。",
                    ko: "시작 잔액을 확인하세요.",
                }
            ),
            offMany: text(
                "Balances don't add up",
                "Kontostände stimmen nicht",
                "Los saldos no cuadran",
                "Les soldes ne concordent pas",
                "Os saldos não batem",
                {
                    it: "I saldi non quadrano",
                    nl: "Saldo's kloppen niet",
                    ja: "残高が合いません",
                    ko: "잔액이 맞지 않아요",
                }
            ),
            offManyDetail: text(
                "{n} accounts are off",
                "{n} Konten weichen ab",
                "{n} cuentas con diferencia",
                "{n} comptes avec un écart",
                "{n} contas com diferença",
                {
                    it: "{n} conti non quadrano",
                    nl: "{n} rekeningen kloppen niet",
                    ja: "{n}件の口座が合いません",
                    ko: "계좌 {n}개가 맞지 않아요",
                }
            ),
            unreadSkipOne: text(
                "Skipping 1 unreadable row",
                "1 unlesbare Zeile wird übersprungen",
                "Se omite 1 fila ilegible",
                "1 ligne illisible ignorée",
                "Ignorando 1 linha ilegível",
                {
                    it: "Salto 1 riga illeggibile",
                    nl: "1 onleesbare rij wordt overgeslagen",
                    ja: "読み取れない1行をスキップ",
                    ko: "읽을 수 없는 1개 행 건너뜀",
                }
            ),
            unreadSkipOther: text(
                "Skipping {n} unreadable rows",
                "{n} unlesbare Zeilen werden übersprungen",
                "Se omiten {n} filas ilegibles",
                "{n} lignes illisibles ignorées",
                "Ignorando {n} linhas ilegíveis",
                {
                    it: "Salto {n} righe illeggibili",
                    nl: "{n} onleesbare rijen worden overgeslagen",
                    ja: "読み取れない{n}行をスキップ",
                    ko: "읽을 수 없는 {n}개 행 건너뜀",
                }
            ),
            chooseCurrency: text(
                "Choose a currency for {name}",
                "Wähle eine Währung für {name}",
                "Elige una moneda para {name}",
                "Choisissez une devise pour {name}",
                "Escolha uma moeda para {name}",
                {
                    it: "Scegli una valuta per {name}",
                    nl: "Kies een valuta voor {name}",
                    ja: "{name}の通貨を選んでください",
                    ko: "{name}의 통화를 선택하세요",
                }
            ),
            chooseCurrencyMany: text(
                "Choose a currency for {n} accounts",
                "Wähle eine Währung für {n} Konten",
                "Elige una moneda para {n} cuentas",
                "Choisissez une devise pour {n} comptes",
                "Escolha uma moeda para {n} contas",
                {
                    it: "Scegli una valuta per {n} conti",
                    nl: "Kies een valuta voor {n} rekeningen",
                    ja: "{n}件の口座の通貨を選んでください",
                    ko: "{n}개 계좌의 통화를 선택하세요",
                }
            ),
            undoBody: text(
                "You can undo the latest import in History.",
                "Du kannst den letzten Import im Verlauf rückgängig machen.",
                "Puedes deshacer la última importación en el Historial.",
                "Vous pouvez annuler le dernier import dans l'historique.",
                "Você pode desfazer a última importação no Histórico.",
                {
                    it: "Puoi annullare l'ultima importazione nella Cronologia.",
                    nl: "Je mag de laatste import ongedaan maken via Geschiedenis.",
                    ja: "最後のインポートは履歴から取り消せます。",
                    ko: "마지막 가져오기는 기록에서 되돌릴 수 있어요.",
                    "pt-PT": "Pode desfazer em Importar, Histórico.",
                }
            ),
            importOne: text(
                "Import 1 entry",
                "1 Eintrag importieren",
                "Importar 1 movimiento",
                "Importer 1 opération",
                "Importar 1 lançamento",
                {
                    it: "Importa 1 movimento",
                    nl: "1 transactie importeren",
                    ja: "1件インポート",
                    ko: "1개 항목 가져오기",
                }
            ),
            importCount: text(
                "Import {count} entries",
                "{count} Einträge importieren",
                "Importar {count} movimientos",
                "Importer {count} opérations",
                "Importar {count} lançamentos",
                {
                    it: "Importa {count} movimenti",
                    nl: "{count} transacties importeren",
                    ja: "{count}件をインポート",
                    ko: "{count}개 항목 가져오기",
                }
            ),
        },
        accounts: {
            title: text("Accounts", "Konten", "Cuentas", "Comptes", "Contas", {
                it: "Conti",
                nl: "Rekeningen",
                ja: "口座",
                ko: "계좌",
            }),
            chooseCurrencyTitle: text(
                "Choose a currency",
                "Wähle eine Währung",
                "Elige una moneda",
                "Choisissez une devise",
                "Escolha uma moeda",
                { it: "Scegli una valuta", nl: "Kies een valuta", ja: "通貨を選んでください", ko: "통화를 선택하세요" }
            ),
            chooseCurrency: text(
                "Choose currency",
                "Währung wählen",
                "Elegir moneda",
                "Choisir une devise",
                "Escolher moeda",
                { it: "Scegli valuta", nl: "Valuta kiezen", ja: "通貨を選ぶ", ko: "통화 선택" }
            ),
            chooseDestination: text(
                "Choose destination",
                "Ziel wählen",
                "Elegir destino",
                "Choisir la destination",
                "Escolher destino",
                { it: "Scegli destinazione", nl: "Kies bestemming", ja: "振り分け先を選ぶ", ko: "들어갈 곳 선택" }
            ),
            account: text("Account", "Konto", "Cuenta", "Compte", "Conta", {
                it: "Conto",
                nl: "Rekening",
                ja: "口座",
                ko: "계좌",
            }),
            entries: text("Entries", "Einträge", "Movimientos", "Opérations", "Lançamentos", {
                it: "Movimenti",
                nl: "Transacties",
                ja: "記録",
                ko: "기록",
                "pt-PT": "Registos",
            }),
            balance: text("Balance", "Kontostand", "Saldo", "Solde", "Saldo", {
                it: "Saldo",
                nl: "Saldo",
                ja: "残高",
                ko: "잔액",
            }),
            bring: text("Bring it in as", "Importieren als", "Traer como", "Importer comme", "Trazer como", {
                it: "Importa come",
                nl: "Importeren als",
                ja: "取り込み方",
                ko: "가져올 방식",
            }),
            groupOpen: text(
                "Open in {app}",
                "In {app} offen",
                "Abiertas en {app}",
                "Ouverts dans {app}",
                "Abertas no {app}",
                { it: "Aperti in {app}", nl: "Open in {app}", ja: "{app}で表示中", ko: "{app}에서 표시 중" }
            ),
            groupHidden: text(
                "Hidden in {app}",
                "In {app} ausgeblendet",
                "Ocultas en {app}",
                "Masqués dans {app}",
                "Ocultas no {app}",
                { it: "Nascosti in {app}", nl: "Verborgen in {app}", ja: "{app}で非表示", ko: "{app}에서 숨김" }
            ),
            groupDeleted: text(
                "Deleted in {app}",
                "In {app} gelöscht",
                "Eliminadas en {app}",
                "Supprimés dans {app}",
                "Excluídas no {app}",
                {
                    it: "Eliminati in {app}",
                    nl: "Verwijderd in {app}",
                    ja: "{app}で削除済み",
                    ko: "{app}에서 삭제됨",
                    "pt-PT": "Eliminadas no {app}",
                }
            ),
            asNew: text("A new account", "Ein neues Konto", "Una cuenta nueva", "Un nouveau compte", "Uma conta nova", {
                it: "Un nuovo conto",
                nl: "Een nieuwe rekening",
                ja: "新しい口座",
                ko: "새 계좌",
            }),
            asCard: text(
                "A new card or loan",
                "Eine neue Karte oder ein neuer Kredit",
                "Una tarjeta o préstamo nuevo",
                "Une nouvelle carte ou un prêt",
                "Um cartão ou empréstimo novo",
                {
                    it: "Una nuova carta o un prestito",
                    nl: "Een nieuwe kaart of lening",
                    ja: "新しいカードまたはローン",
                    ko: "새 카드 또는 대출",
                }
            ),
            newShort: text("New account", "Neues Konto", "Cuenta nueva", "Nouveau compte", "Conta nova", {
                it: "Nuovo conto",
                nl: "Nieuwe rekening",
                ja: "新しい口座",
                ko: "새 계좌",
            }),
            newCardShort: text(
                "New card or loan",
                "Neue Karte oder Kredit",
                "Tarjeta o préstamo nuevo",
                "Nouvelle carte ou prêt",
                "Cartão ou empréstimo novo",
                {
                    it: "Nuova carta o prestito",
                    nl: "Nieuwe kaart of lening",
                    ja: "新しいカードまたはローン",
                    ko: "새 카드 또는 대출",
                }
            ),
            joinName: text(
                "Join {name}",
                "Mit {name} zusammenführen",
                "Unir a {name}",
                "Fusionner avec {name}",
                "Juntar a {name}",
                { it: "Unisci a {name}", nl: "Samenvoegen met {name}", ja: "{name}に統合", ko: "{name}에 합치기" }
            ),
            skip: text("Skip", "Überspringen", "Omitir", "Ignorer", "Ignorar", {
                it: "Salta",
                nl: "Overslaan",
                ja: "スキップ",
                ko: "건너뛰기",
            }),
            newCurrency: text(
                "New · {currency}",
                "Neu · {currency}",
                "Nueva · {currency}",
                "Nouveau · {currency}",
                "Nova · {currency}",
                {
                    it: "Nuovo · {currency}",
                    nl: "Nieuw · {currency}",
                    ja: "新規 · {currency}",
                    ko: "새 계좌 · {currency}",
                }
            ),
            currency: {
                COP: text(
                    "Colombian pesos",
                    "Kolumbianische Pesos",
                    "Pesos colombianos",
                    "Pesos colombiens",
                    "Pesos colombianos",
                    { it: "Pesos colombiani", nl: "Colombiaanse pesos", ja: "コロンビアペソ", ko: "콜롬비아 페소" }
                ),
                EUR: text("Euros", "Euro", "Euros", "Euros", "Euros", {
                    it: "Euro",
                    nl: "Euro",
                    ja: "ユーロ",
                    ko: "유로",
                }),
                USD: text("Dollars", "Dollar", "Dólares", "Dollars", "Dólares", {
                    it: "Dollari",
                    nl: "Dollar",
                    ja: "ドル",
                    ko: "달러",
                }),
                VES: text("Bolívares", "Bolívares", "Bolívares", "Bolívares", "Bolívares", {
                    it: "Bolívar",
                    nl: "Bolívar",
                    ja: "ボリバル",
                    ko: "볼리바르",
                }),
            },
            other: text("Other", "Andere Option", "Otra opción", "Autre option", "Outra opção", {
                it: "Altra opzione",
                nl: "Andere optie",
                ja: "その他",
                ko: "기타",
            }),
            noteTuCaja: text(
                "Each account uses the currency you choose.",
                "Jedes Konto nutzt die Währung, die du wählst.",
                "Cada cuenta usa la moneda que elijas.",
                "Chaque compte utilise la devise que vous choisissez.",
                "Cada conta usa a moeda que você escolher.",
                {
                    it: "Ogni conto usa la valuta che scegli.",
                    nl: "Elke rekening gebruikt de valuta die je kiest.",
                    ja: "各口座は選んだ通貨を使います。",
                    ko: "각 계좌는 선택한 통화를 사용해요.",
                }
            ),
            balanceCheck: text(
                "Balance check",
                "Saldenprüfung",
                "Revisión de saldos",
                "Vérification des soldes",
                "Conferência de saldos",
                { it: "Controllo saldi", nl: "Saldocontrole", ja: "残高チェック", ko: "잔액 확인" }
            ),
            compared: text(
                "Accounts compared",
                "Konten verglichen",
                "Cuentas comparadas",
                "Comptes comparés",
                "Contas comparadas",
                { it: "Conti confrontati", nl: "Rekeningen vergeleken", ja: "比較した口座", ko: "비교한 계좌" }
            ),
            checkedAgain: text(
                "Balances are checked again after import.",
                "Die Salden werden nach dem Import erneut geprüft.",
                "Los saldos se revisan de nuevo después de importar.",
                "Les soldes sont vérifiés à nouveau après l'import.",
                "Os saldos são conferidos novamente após a importação.",
                {
                    it: "I saldi vengono ricontrollati dopo l'importazione.",
                    nl: "De saldi worden na het importeren opnieuw gecontroleerd.",
                    ja: "インポート後に残高をもう一度確認します。",
                    ko: "가져오기 후 잔액을 다시 확인해요.",
                }
            ),
            matchOf: text(
                "{matches} of {total} match",
                "{matches} von {total} stimmen",
                "{matches} de {total} coinciden",
                "{matches} sur {total} correspondent",
                "{matches} de {total} coincidem",
                {
                    it: "{matches} su {total} corrispondono",
                    nl: "{matches} van {total} kloppen",
                    ja: "{total}件中{matches}件が一致",
                    ko: "{total}개 중 {matches}개 일치",
                }
            ),
            summary: text("{n} accounts", "{n} Konten", "{n} cuentas", "{n} comptes", "{n} contas", {
                it: "{n} conti",
                nl: "{n} rekeningen",
                ja: "{n}件の口座",
                ko: "계좌 {n}개",
            }),
        },
        categories: {
            title: text("Categories", "Kategorien", "Categorías", "Catégories", "Categorias", {
                it: "Categorie",
                nl: "Categorieën",
                ja: "カテゴリ",
                ko: "카테고리",
            }),
            use: text(
                "Use categories",
                "Kategorien verwenden",
                "Usar categorías",
                "Utiliser les catégories",
                "Usar categorias",
                { it: "Usa le categorie", nl: "Categorieën gebruiken", ja: "カテゴリを使う", ko: "카테고리 사용" }
            ),
            outlayrs: text("Outlayr's", "Von Outlayr", "Las de Outlayr", "Celles d'Outlayr", "As do Outlayr", {
                it: "Di Outlayr",
                nl: "Van Outlayr",
                ja: "Outlayr",
                ko: "Outlayr",
            }),
            mine: text("Mine", "Meine", "Las mías", "Les miennes", "As minhas", {
                it: "Mie",
                nl: "Mijn",
                ja: "自分の",
                ko: "내 것",
            }),
            expenses: text("Expenses", "Ausgaben", "Gastos", "Dépenses", "Despesas", {
                it: "Spese",
                nl: "Uitgaven",
                ja: "支出",
                ko: "지출",
            }),
            income: text("Income", "Einnahmen", "Ingresos", "Revenus", "Receitas", {
                it: "Entrate",
                nl: "Inkomsten",
                ja: "収入",
                ko: "수입",
            }),
            inMm: text("In {app}", "In {app}", "En {app}", "Dans {app}", "No {app}", {
                it: "In {app}",
                nl: "In {app}",
                ja: "{app}内",
                ko: "{app} 안",
            }),
            entries: text("Entries", "Einträge", "Movimientos", "Opérations", "Lançamentos", {
                it: "Movimenti",
                nl: "Transacties",
                ja: "記録",
                ko: "기록",
                "pt-PT": "Registos",
            }),
            goesTo: text("Goes to", "Geht nach", "Va a", "Va vers", "Vai para", {
                it: "Va a",
                nl: "Gaat naar",
                ja: "振り分け先",
                ko: "들어갈 곳",
            }),
            how: text("How", "Wie", "Cómo", "Comment", "Como", { it: "Come", nl: "Hoe", ja: "方法", ko: "방법" }),
            matched: text("Matched", "Zugeordnet", "Emparejada", "Associée", "Associada", {
                it: "Abbinati",
                nl: "Gekoppeld",
                ja: "一致",
                ko: "일치",
            }),
            newTag: text("New", "Neu", "Nueva", "Nouvelle", "Nova", {
                it: "Nuovo",
                nl: "Nieuw",
                ja: "新規",
                ko: "새 항목",
            }),
            inParent: text("In {parent}", "In {parent}", "En {parent}", "Dans {parent}", "Em {parent}", {
                it: "In {parent}",
                nl: "In {parent}",
                ja: "{parent}内",
                ko: "{parent} 안",
            }),
            left: text("Left out", "Weggelassen", "Fuera", "Exclue", "Fora", {
                it: "Esclusi",
                nl: "Weggelaten",
                ja: "除外",
                ko: "제외됨",
            }),
            noEntries: text("No entries", "Keine Einträge", "Sin movimientos", "Aucune opération", "Sem lançamentos", {
                it: "Nessun movimento",
                nl: "Geen transacties",
                ja: "記録なし",
                ko: "기록 없음",
                "pt-PT": "Sem registos",
            }),
            leave: text("Skip", "Überspringen", "Omitir", "Ignorer", "Ignorar", {
                it: "Salta",
                nl: "Overslaan",
                ja: "スキップ",
                ko: "건너뛰기",
            }),
            newCategory: text(
                "New category",
                "Neue Kategorie",
                "Categoría nueva",
                "Nouvelle catégorie",
                "Categoria nova",
                { it: "Nuova categoria", nl: "Nieuwe categorie", ja: "新しいカテゴリ", ko: "새 카테고리" }
            ),
            resetNote: text(
                "Changing the category set also resets category and budget choices.",
                "Änderst du das Kategorienset, werden auch Kategorie- und Budgetauswahl zurückgesetzt.",
                "Cambiar el conjunto de categorías también restablece las opciones de categorías y presupuestos.",
                "Changer l'ensemble des catégories réinitialise aussi les choix de catégories et de budgets.",
                "Mudar o conjunto de categorias também reinicia as escolhas de categorias e orçamentos.",
                {
                    it: "Cambiare il set di categorie reseta anche le scelte di categorie e budget.",
                    nl: "Het wijzigen van de categorieset zet ook categorie- en budgetkeuzes terug.",
                    ja: "カテゴリセットを変えると、カテゴリと予算の選択もリセットされます。",
                    ko: "카테고리 세트를 바꾸면 카테고리와 예산 선택도 초기화돼요.",
                }
            ),
        },
        uncategorized: {
            title: text("No category", "Keine Kategorie", "Sin categoría", "Sans catégorie", "Sem categoria", {
                it: "Nessuna categoria",
                nl: "Geen categorie",
                ja: "カテゴリなし",
                ko: "카테고리 없음",
            }),
            makeTransfers: text(
                "Make them transfers",
                "Zu Umbuchungen machen",
                "Convertirlas en transferencias",
                "En faire des virements",
                "Transformar em transferências",
                {
                    it: "Trasformali in trasferimenti",
                    nl: "Maak er overboekingen van",
                    ja: "振替にする",
                    ko: "이체로 만들기",
                }
            ),
            pairsHint: text(
                "Same day and amount, opposite accounts.",
                "Gleicher Tag und Betrag, entgegengesetzte Konten.",
                "Mismo día y monto, cuentas opuestas.",
                "Même jour et montant, comptes opposés.",
                "Mesmo dia e valor, contas opostas.",
                {
                    "es-ES": "Mismo día e importe, sale de una cuenta y entra en otra.",
                    it: "Stesso giorno e importo, conti opposti.",
                    nl: "Zelfde dag en bedrag, omgekeerde rekeningen.",
                    ja: "同じ日付と金額、反対の口座。",
                    ko: "같은 날짜와 금액, 반대 계좌예요.",
                }
            ),
            treatAlike: text(
                "Treat them like the rest",
                "Wie den Rest behandeln",
                "Tratarlas como el resto",
                "Les traiter comme le reste",
                "Tratar como o resto",
                {
                    it: "Trattali come gli altri",
                    nl: "Behandel ze zoals de rest",
                    ja: "ほかと同じように扱う",
                    ko: "나머지와 똑같이 처리",
                }
            ),
            treatAlikeHint: text(
                "Keep each side as a separate entry.",
                "Behalte jede Seite als eigenen Eintrag.",
                "Mantén cada lado como un movimiento separado.",
                "Gardez chaque côté comme une opération distincte.",
                "Mantenha cada lado como um lançamento separado.",
                {
                    it: "Mantieni ogni lato come movimento separato.",
                    nl: "Houd elke kant als aparte transactie.",
                    ja: "両方を別々の記録として残します。",
                    ko: "각각을 별도의 항목으로 유지해요.",
                }
            ),
            date: text("Date", "Datum", "Fecha", "Date", "Data", { it: "Data", nl: "Datum", ja: "日付", ko: "날짜" }),
            from: text("From", "Von", "Desde", "De", "De", { it: "Da", nl: "Van", ja: "元", ko: "출처" }),
            to: text("To", "Nach", "Hasta", "Vers", "Para", { it: "A", nl: "Naar", ja: "振替先", ko: "받는 곳" }),
            amount: text("Amount", "Betrag", "Monto", "Montant", "Valor", {
                "es-ES": "Importe",
                it: "Importo",
                nl: "Bedrag",
                ja: "金額",
                ko: "금액",
            }),
            more: text("{n} more", "{n} weitere", "{n} más", "{n} de plus", "mais {n}", {
                it: "Altri {n}",
                nl: "{n} meer",
                ja: "ほか{n}件",
                ko: "{n}건 더",
            }),
            rest: text("The other {n}", "Die anderen {n}", "Los otros {n}", "Les {n} autres", "Os outros {n}", {
                it: "Gli altri {n}",
                nl: "De andere {n}",
                ja: "残りの{n}件",
                ko: "나머지 {n}건",
            }),
            leave: text(
                "Leave them without a category",
                "Ohne Kategorie lassen",
                "Dejarlos sin categoría",
                "Les laisser sans catégorie",
                "Deixá-los sem categoria",
                {
                    it: "Lasciali senza categoria",
                    nl: "Laat ze zonder categorie",
                    ja: "カテゴリなしで残す",
                    ko: "카테고리 없이 두기",
                }
            ),
            leaveHint: text(
                "They still count in totals and balances.",
                "Sie zählen trotzdem in Summen und Kontoständen.",
                "Igual cuentan en los totales y saldos.",
                "Ils comptent quand même dans les totaux et les soldes.",
                "Continuam contando nos totais e saldos.",
                {
                    it: "Contano comunque nei totali e nei saldi.",
                    nl: "Ze tellen nog steeds mee in totalen en saldo's.",
                    ja: "合計と残高には含まれます。",
                    ko: "합계와 잔액에는 계속 포함돼요.",
                    "pt-PT": "Continuam a contar nos totais e saldos.",
                }
            ),
            other: text(
                "Use Other and Other income",
                "Other und Other income verwenden",
                "Usar Other y Other income",
                "Utiliser Other et Other income",
                "Usar Other e Other income",
                {
                    it: "Usa Other e Other income",
                    nl: "Other en Other income gebruiken",
                    ja: "OtherとOther incomeを使う",
                    ko: "Other와 Other income 사용하기",
                }
            ),
            otherHint: text(
                "Separate expenses from income.",
                "Trenne Ausgaben von Einnahmen.",
                "Separa gastos de ingresos.",
                "Séparez dépenses et revenus.",
                "Separe despesas de receitas.",
                {
                    it: "Separa spese ed entrate.",
                    nl: "Scheid uitgaven van inkomsten.",
                    ja: "支出と収入を分けます。",
                    ko: "지출과 수입을 나눠요.",
                }
            ),
        },
        budgets: {
            title: text(
                "Monthly budgets",
                "Monatliche Budgets",
                "Presupuestos mensuales",
                "Budgets mensuels",
                "Orçamentos mensais",
                { it: "Budget mensili", nl: "Maandbudgetten", ja: "月ごとの予算", ko: "월별 예산" }
            ),
            category: text("Category", "Kategorie", "Categoría", "Catégorie", "Categoria", {
                it: "Categoria",
                nl: "Categorie",
                ja: "カテゴリ",
                ko: "카테고리",
            }),
            spent: text("Spent", "Ausgegeben", "Gastado", "Dépensé", "Gasto", {
                it: "Speso",
                nl: "Uitgegeven",
                ja: "支出",
                ko: "지출",
            }),
            used: text("Used", "Genutzt", "Usado", "Utilisé", "Usado", {
                it: "Usato",
                nl: "Gebruikt",
                ja: "使用率",
                ko: "사용률",
            }),
            limit: text("Limit", "Limit", "Límite", "Limite", "Limite", {
                it: "Limite",
                nl: "Limiet",
                ja: "上限",
                ko: "한도",
            }),
            bring: text("Bring", "Importieren", "Traer", "Importer", "Trazer", {
                it: "Importa",
                nl: "Meenemen",
                ja: "取り込む",
                ko: "가져오기",
            }),
            total: text(
                "{n} selected · {amount} per month",
                "{n} ausgewählt · {amount} pro Monat",
                "{n} seleccionados · {amount} al mes",
                "{n} sélectionnés · {amount} par mois",
                "{n} selecionados · {amount} por mês",
                {
                    it: "{n} selezionati · {amount} al mese",
                    nl: "{n} geselecteerd · {amount} per maand",
                    ja: "{n}件選択 · 毎月{amount}",
                    ko: "{n}개 선택 · 월 {amount}",
                }
            ),
            hint: text(
                "Budgets start this month. {month} spending already counts.",
                "Budgets starten diesen Monat. Ausgaben im {month} zählen bereits.",
                "Los presupuestos empiezan este mes. El gasto de {month} ya cuenta.",
                "Les budgets commencent ce mois-ci. Les dépenses de {month} comptent déjà.",
                "Os orçamentos começam neste mês. Os gastos de {month} já contam.",
                {
                    it: "I budget iniziano questo mese. La spesa di {month} conta già.",
                    nl: "Budgetten beginnen deze maand. Uitgaven in {month} tellen al mee.",
                    ja: "予算は今月から始まります。{month}の支出もすでに含まれます。",
                    ko: "예산은 이번 달부터 시작해요. {month} 지출도 이미 반영돼요.",
                }
            ),
        },
        balances: {
            title: text("Balances", "Kontostände", "Saldos", "Soldes des comptes", "Saldos", {
                it: "Saldi",
                nl: "Saldo's",
                ja: "残高",
                ko: "잔액",
            }),
            account: text("Account", "Konto", "Cuenta", "Compte", "Conta", {
                it: "Conto",
                nl: "Rekening",
                ja: "口座",
                ko: "계좌",
            }),
            shows: text("{app} shows", "{app} zeigt", "{app} muestra", "{app} affiche", "O {app} mostra", {
                it: "{app} mostra",
                nl: "{app} toont",
                ja: "{app}の表示",
                ko: "{app} 표시",
            }),
            adds: text(
                "Entries add up to",
                "Einträge ergeben",
                "Los movimientos suman",
                "Les opérations totalisent",
                "Os lançamentos somam",
                {
                    it: "I movimenti sommano a",
                    nl: "Transacties tellen op tot",
                    ja: "記録の合計",
                    ko: "기록 합계",
                    "pt-PT": "Os registos somam",
                }
            ),
            off: text("Off by", "Abweichung", "Diferencia", "Écart", "Diferença", {
                it: "Differenza",
                nl: "Verschil",
                ja: "差",
                ko: "차이",
            }),
            match: text("Match", "Stimmt", "Igualar", "Aligner", "Igualar", {
                it: "Corrisponde",
                nl: "Klopt",
                ja: "一致",
                ko: "일치",
            }),
            differsOne: text(
                "{n} account differs",
                "{n} Konto weicht ab",
                "{n} cuenta difiere",
                "{n} compte diffère",
                "{n} conta difere",
                {
                    it: "{n} conto differisce",
                    nl: "{n} rekening wijkt af",
                    ja: "{n}件の口座が異なります",
                    ko: "{n}개 계좌가 달라요",
                }
            ),
            differsOther: text(
                "{n} accounts differ",
                "{n} Konten weichen ab",
                "{n} cuentas difieren",
                "{n} comptes diffèrent",
                "{n} contas diferem",
                {
                    it: "{n} conti differiscono",
                    nl: "{n} rekeningen wijken af",
                    ja: "{n}件の口座が異なります",
                    ko: "{n}개 계좌가 달라요",
                }
            ),
            allMatch: text(
                "All balances match",
                "Alle Salden stimmen",
                "Todos los saldos coinciden",
                "Tous les soldes correspondent",
                "Todos os saldos coincidem",
                {
                    it: "Tutti i saldi corrispondono",
                    nl: "Alle saldi kloppen",
                    ja: "すべての残高が一致",
                    ko: "모든 잔액이 일치해요",
                }
            ),
            opens: text(
                "Open {name} at {opening}",
                "{name} bei {opening} eröffnen",
                "Abrir {name} en {opening}",
                "Ouvrir {name} à {opening}",
                "Abrir {name} com {opening}",
                {
                    it: "Apri {name} a {opening}",
                    nl: "{name} openen op {opening}",
                    ja: "{name}を{opening}で開始",
                    ko: "{name}을(를) {opening}로 시작",
                }
            ),
            matchDetail: text(
                "Its balance will match {app} at {shown}.",
                "Sein Saldo stimmt dann mit {app} bei {shown} überein.",
                "Su saldo coincidirá con {app} en {shown}.",
                "Son solde correspondra à {app} à {shown}.",
                "O saldo vai bater com {app} em {shown}.",
                {
                    it: "Il saldo corrisponderà a {app} a {shown}.",
                    nl: "Het saldo komt dan overeen met {app} op {shown}.",
                    ja: "残高は{app}の{shown}と一致します。",
                    ko: "잔액이 {app}의 {shown}과 일치하게 돼요.",
                }
            ),
            opensZero: text(
                "Open {name} at zero",
                "{name} bei null eröffnen",
                "Abrir {name} en cero",
                "Ouvrir {name} à zéro",
                "Abrir {name} em zero",
                {
                    it: "Apri {name} a zero",
                    nl: "{name} openen op nul",
                    ja: "{name}を0で開始",
                    ko: "{name}을(를) 0으로 시작",
                }
            ),
            opensZeroDetail: text(
                "The entries leave {shown} in Outlayr.",
                "Die Einträge lassen {shown} in Outlayr.",
                "Los movimientos dejan {shown} en Outlayr.",
                "Les opérations laissent {shown} dans Outlayr.",
                "Os lançamentos deixam {shown} no Outlayr.",
                {
                    it: "I movimenti lasciano {shown} in Outlayr.",
                    nl: "De transacties laten {shown} in Outlayr achter.",
                    ja: "記録によりOutlayrの残高は{shown}になります。",
                    ko: "항목을 반영하면 Outlayr에 {shown}이(가) 남아요.",
                }
            ),
            matching: text(
                "Matching balances",
                "Passende Salden",
                "Saldos que coinciden",
                "Soldes correspondants",
                "Saldos correspondentes",
                { it: "Saldi corrispondenti", nl: "Overeenkomende saldi", ja: "一致する残高", ko: "일치하는 잔액" }
            ),
        },
        start: {
            title: text("Starting from", "Ab", "Empezando desde", "À partir de", "Começando de", {
                it: "Si parte da",
                nl: "Beginnend bij",
                ja: "開始日",
                ko: "시작 시점",
                "pt-PT": "A começar de",
            }),
            both: text(
                "Both have entries from {day}",
                "Beide haben Einträge ab dem {day}",
                "Ambos tienen movimientos desde el {day}",
                "Les deux ont des opérations depuis le {day}",
                "Ambos têm lançamentos desde {day}",
                {
                    it: "Entrambi hanno movimenti dal {day}",
                    nl: "Beide hebben transacties vanaf {day}",
                    ja: "どちらにも{day}からの記録があります",
                    ko: "둘 다 {day}부터 기록이 있어요",
                    "pt-PT": "Ambos têm registos desde {day}",
                }
            ),
            cutoff: text(
                "Stop {app} before {day}",
                "{app} vor dem {day} beenden",
                "Parar {app} antes del {day}",
                "Arrêter {app} avant le {day}",
                "Parar o {app} antes de {day}",
                {
                    it: "Smetti di usare {app} prima del {day}",
                    nl: "Stop met {app} vóór {day}",
                    ja: "{day}より前に{app}の使用をやめてください",
                    ko: "{day} 전에 {app} 사용을 멈추세요",
                }
            ),
            cutoffHint: text(
                "Keep the entries already in Outlayr.",
                "Behalte die bereits in Outlayr vorhandenen Einträge.",
                "Mantén los movimientos que ya tienes en Outlayr.",
                "Conservez les opérations déjà présentes dans Outlayr.",
                "Mantenha os lançamentos que já están no Outlayr.",
                {
                    it: "Mantieni i movimenti già presenti in Outlayr.",
                    nl: "Behoud de transacties die al in Outlayr staan.",
                    ja: "Outlayrにすでにある記録はそのまま残します。",
                    ko: "Outlayr에 이미 있는 항목은 그대로 둬요.",
                    "pt-PT": "Seus registos do Outlayr a partir daí ficam como estão.",
                }
            ),
            skip: text(
                "Bring everything, skip matches",
                "Alles übernehmen, Übereinstimmungen überspringen",
                "Traer todo, omitir coincidencias",
                "Tout importer, ignorer les doublons",
                "Trazer tudo, pular coincidências",
                {
                    it: "Importa tutto, salta le corrispondenze",
                    nl: "Alles meenemen, overeenkomsten overslaan",
                    ja: "すべて取り込み、一致分はスキップ",
                    ko: "모두 가져오기, 일치 항목은 건너뛰기",
                }
            ),
            skipHint: text(
                "Match account, date, amount and currency.",
                "Konto, Datum, Betrag und Währung stimmen überein.",
                "Coinciden cuenta, fecha, monto y moneda.",
                "Même compte, date, montant et devise.",
                "Mesma conta, data, valor e moeda.",
                {
                    it: "Stesso conto, data, importo e valuta.",
                    nl: "Zelfde rekening, datum, bedrag en valuta.",
                    ja: "口座、日付、金額、通貨が一致します。",
                    ko: "계좌, 날짜, 금액, 통화가 같아요.",
                }
            ),
            skipHintPending: text(
                "Counted once every account has a currency.",
                "Gezählt, sobald jedes Konto eine Währung hat.",
                "Se cuenta cuando cada cuenta tenga una moneda.",
                "Compté dès que chaque compte a une devise.",
                "Contado quando cada conta tiver uma moeda.",
                {
                    "es-ES":
                        "Misma cuenta, día, importe y moneda cuentan como coincidencia. Se cuentan cuando cada cuenta tenga moneda.",
                    it: "Contato quando ogni conto ha una valuta.",
                    nl: "Geteld zodra elke rekening een valuta heeft.",
                    ja: "すべての口座に通貨が設定されると数えます。",
                    ko: "모든 계좌에 통화가 정해지면 집계해요.",
                }
            ),
            all: text("Bring everything", "Alles übernehmen", "Traer todo", "Tout importer", "Trazer tudo", {
                it: "Importa tutto",
                nl: "Alles meenemen",
                ja: "すべて取り込む",
                ko: "모두 가져오기",
            }),
            allHint: text(
                "Overlapping days may count twice.",
                "Überlappende Tage können doppelt zählen.",
                "Los días que se solapan pueden contar dos veces.",
                "Les jours qui se chevauchent peuvent compter deux fois.",
                "Os dias sobrepostos podem contar duas vezes.",
                {
                    it: "I giorni sovrapposti possono contare due volte.",
                    nl: "Overlappende dagen kunnen dubbel tellen.",
                    ja: "重なる日は二重に数えられる場合があります。",
                    ko: "겹치는 날짜는 두 번 집계될 수 있어요.",
                }
            ),
            overlap: text("Overlap", "Überlappung", "Solapamiento", "Chevauchement", "Sobreposição", {
                it: "Sovrapposizione",
                nl: "Overlap",
                ja: "重複",
                ko: "겹침",
            }),
            date: text("Date", "Datum", "Fecha", "Date", "Data", { it: "Data", nl: "Datum", ja: "日付", ko: "날짜" }),
            outlayrLabel: text("Outlayr", "Outlayr", "Outlayr", "Outlayr", "Outlayr", {
                it: "Outlayr",
                nl: "Outlayr",
                ja: "Outlayr",
                ko: "Outlayr",
            }),
            same: text(
                "Same in both",
                "In beiden gleich",
                "Iguales en ambos",
                "Identiques dans les deux",
                "Iguais nos dois",
                { it: "Uguali in entrambi", nl: "Gelijk in beide", ja: "両方で同じ", ko: "양쪽이 같음" }
            ),
            note: text(
                "A repeated day can inflate spending. Leave out matches to keep existing entries.",
                "Ein doppelter Tag kann die Ausgaben aufblähen. Lass Übereinstimmungen weg, um vorhandene Einträge zu behalten.",
                "Un día repetido puede inflar el gasto. Omite las coincidencias para conservar lo que ya tienes.",
                "Un jour en double peut gonfler les dépenses. Ignorez les correspondances pour garder l'existant.",
                "Um dia repetido pode inflar os gastos. Ignore as correspondências para manter o que já existe.",
                {
                    it: "Un giorno ripetuto può gonfiare la spesa. Salta le corrispondenze per tenere i movimenti esistenti.",
                    nl: "Een dubbele dag kan de uitgaven opblazen. Sla overeenkomsten over om bestaande transacties te houden.",
                    ja: "同じ日が重なると支出が膨らむことがあります。一致を省いて既存の記録を残してください。",
                    ko: "같은 날이 겹치면 지출이 부풀려질 수 있어요. 기존 항목을 유지하려면 일치하는 항목을 건너뛰세요.",
                }
            ),
        },
        done: {
            title: text("Done", "Fertig", "Listo", "Terminé", "Concluir", {
                "es-ES": "Hecho",
                it: "Fatto",
                nl: "Klaar",
                ja: "完了",
                ko: "완료",
            }),
            entries: text("Entries", "Einträge", "Movimientos", "Opérations", "Lançamentos", {
                it: "Movimenti",
                nl: "Transacties",
                ja: "記録",
                ko: "기록",
                "pt-PT": "Registos",
            }),
            accounts: text("Accounts", "Konten", "Cuentas", "Comptes", "Contas", {
                it: "Conti",
                nl: "Rekeningen",
                ja: "口座",
                ko: "계좌",
            }),
            categories: text(
                "New categories",
                "Neue Kategorien",
                "Categorías nuevas",
                "Nouvelles catégories",
                "Novas categorias",
                { it: "Nuove categorie", nl: "Nieuwe categorieën", ja: "新しいカテゴリ", ko: "새 카테고리" }
            ),
            budgets: text("Budgets", "Budgets", "Presupuestos", "Budgets", "Orçamentos", {
                it: "Budget",
                nl: "Budgetten",
                ja: "予算",
                ko: "예산",
            }),
            account: text("Account", "Konto", "Cuenta", "Compte", "Conta", {
                it: "Conto",
                nl: "Rekening",
                ja: "口座",
                ko: "계좌",
            }),
            status: text("Status", "Status", "Estado", "Statut", "Status", {
                it: "Stato",
                nl: "Status",
                ja: "状態",
                ko: "상태",
            }),
            matches: text("Matches", "Stimmt", "Coincide", "Correspond", "Confere", {
                it: "Corrisponde",
                nl: "Klopt",
                ja: "一致",
                ko: "일치",
            }),
            adjusted: text(
                "Opening adjusted",
                "Eröffnung angepasst",
                "Apertura ajustada",
                "Ouverture ajustée",
                "Abertura ajustada",
                { it: "Apertura adattata", nl: "Opening aangepast", ja: "開始残高を調整", ko: "시작 잔액 조정됨" }
            ),
            differs: text(
                "Off by {amount}",
                "{amount} daneben",
                "Difiere en {amount}",
                "Écart de {amount}",
                "Diferença de {amount}",
                { it: "Scostamento di {amount}", nl: "{amount} ernaast", ja: "{amount}ずれ", ko: "{amount} 차이" }
            ),
            noCheckTitle: text(
                "No balances to check",
                "Keine Salden zu prüfen",
                "No hay saldos por revisar",
                "Aucun solde à vérifier",
                "Nenhum saldo para conferir",
                {
                    it: "Nessun saldo da controllare",
                    nl: "Geen saldi om te controleren",
                    ja: "確認する残高はありません",
                    ko: "확인할 잔액이 없어요",
                }
            ),
            noCheck: text(
                "{app} didn't include account balances.",
                "{app} enthielt keine Kontosalden.",
                "{app} no incluyó saldos de cuentas.",
                "{app} n'a pas inclus de soldes de comptes.",
                "{app} não incluiu saldos das contas.",
                {
                    it: "{app} non include i saldi dei conti.",
                    nl: "{app} bevatte geen rekeningstanden.",
                    ja: "{app}には口座残高が含まれていませんでした。",
                    ko: "{app}에 계좌 잔액이 포함되지 않았어요.",
                }
            ),
            undoNotice: text(
                "Undo keeps later entries",
                "Rückgängig lassen spätere Einträge stehen",
                "Deshacer conserva los movimientos posteriores",
                "Annuler conserve les opérations suivantes",
                "Desfazer mantém os lançamentos posteriores",
                {
                    it: "Annulla mantiene i movimenti successivi",
                    nl: "Ongedaan maken laat latere transacties staan",
                    ja: "取り消しても後の記録は残ります",
                    ko: "되돌려도 이후 항목은 남아요",
                }
            ),
            undo: text(
                "Undo import",
                "Import rückgängig machen",
                "Deshacer importación",
                "Annuler l'import",
                "Desfazer importação",
                {
                    it: "Annulla importazione",
                    nl: "Import ongedaan maken",
                    ja: "インポートを取り消す",
                    ko: "가져오기 취소",
                }
            ),
            undoConfirm: text(
                "Undo the {app} import?",
                "Den {app}-Import rückgängig machen?",
                "¿Deshacer la importación de {app}?",
                "Annuler l'import {app} ?",
                "Desfazer a importação do {app}?",
                {
                    it: "Annullare l'importazione da {app}?",
                    nl: "De import van {app} ongedaan maken?",
                    ja: "{app}のインポートを取り消しますか？",
                    ko: "{app} 가져오기를 취소할까요?",
                }
            ),
            undoBody: text(
                "Remove the {n} entries, accounts and categories imported on {day}? Later entries stay.",
                "Die {n} Einträge, Konten und Kategorien vom {day} entfernen? Spätere Einträge bleiben.",
                "¿Quitar los {n} movimientos, cuentas y categorías importados el {day}? Lo posterior se queda.",
                "Supprimer les {n} opérations, comptes et catégories importés le {day} ? Les opérations suivantes restent.",
                "Remover os {n} lançamentos, contas e categorias importados em {day}? Os lançamentos posteriores ficam.",
                {
                    "es-ES":
                        "{n} movimientos del {day}. Quita todo lo que añadió esta importación. Lo que registraste después se queda.",
                    it: "Rimuovere i {n} movimenti, conti e categorie importati il {day}? I movimenti successivi restano.",
                    nl: "De {n} transacties, rekeningen en categorieën van {day} verwijderen? Latere transacties blijven.",
                    ja: "{day}にインポートした{n}件の記録、口座、カテゴリを削除しますか？後の記録は残ります。",
                    ko: "{day}에 가져온 {n}개 항목, 계좌, 카테고리를 삭제할까요? 이후 항목은 남아요.",
                    "pt-PT":
                        "{n} registos de {day}. Remove tudo o que esta importação adicionou. O que registou depois fica.",
                }
            ),
            undoFailedTitle: text(
                "Couldn't undo the import",
                "Der Import konnte nicht rückgängig gemacht werden",
                "No se pudo deshacer la importación",
                "Impossible d'annuler l'import",
                "Não foi possível desfazer a importação",
                {
                    it: "Impossibile annullare l'importazione",
                    nl: "De import kon niet ongedaan worden gemaakt",
                    ja: "インポートを取り消せませんでした",
                    ko: "가져오기를 되돌리지 못했어요",
                }
            ),
            undoFailedBody: text(
                "Retry in a moment.",
                "Versuche es gleich noch einmal.",
                "Vuelve a intentarlo en un momento.",
                "Réessayez dans un instant.",
                "Tente novamente daqui a pouco.",
                {
                    it: "Riprova tra un momento.",
                    nl: "Probeer het zo opnieuw.",
                    ja: "少ししてから再試行してください。",
                    ko: "잠시 후 다시 시도하세요.",
                }
            ),
            openTransactions: text(
                "Open transactions",
                "Einträge öffnen",
                "Abrir movimientos",
                "Ouvrir les opérations",
                "Abrir lançamentos",
                {
                    it: "Apri i movimenti",
                    nl: "Transacties openen",
                    ja: "記録を開く",
                    ko: "기록 열기",
                    "pt-PT": "Abrir registos",
                }
            ),
            undone: text(
                "Import undone",
                "Import rückgängig gemacht",
                "Importación deshecha",
                "Import annulé",
                "Importação desfeita",
                {
                    it: "Importazione annullata",
                    nl: "Import ongedaan gemaakt",
                    ja: "インポートを取り消しました",
                    ko: "가져오기를 취소했어요",
                }
            ),
            undoneMessage: text(
                "The imported entries and accounts were removed.",
                "Die importierten Einträge und Konten wurden entfernt.",
                "Se quitaron los movimientos y cuentas importados.",
                "Les opérations et comptes importés ont été supprimés.",
                "Os lançamentos e contas importados foram removidos.",
                {
                    it: "I movimenti e i conti importati sono stati rimossi.",
                    nl: "De geïmporteerde transacties en rekeningen zijn verwijderd.",
                    ja: "インポートした記録と口座を削除しました。",
                    ko: "가져온 항목과 계좌를 삭제했어요.",
                }
            ),
        },
        importing: {
            progress: text(
                "Importing {n} entries…",
                "{n} Einträge werden importiert…",
                "Importando {n} movimientos…",
                "Import de {n} opérations…",
                "Importando {n} lançamentos…",
                {
                    it: "Importazione di {n} movimenti…",
                    nl: "{n} transacties importeren…",
                    ja: "{n}件をインポート中…",
                    ko: "{n}개 항목 가져오는 중…",
                }
            ),
            body: text(
                "Keep this tab open while they're saved.",
                "Lass diesen Tab offen, während gespeichert wird.",
                "Mantén esta pestaña abierta mientras se guardan.",
                "Gardez cet onglet ouvert pendant l'enregistrement.",
                "Mantenha esta aba aberta enquanto são salvos.",
                {
                    it: "Tieni questa scheda aperta durante il salvataggio.",
                    nl: "Houd dit tabblad open terwijl het wordt opgeslagen.",
                    ja: "保存中はこのタブを開いたままにしてください。",
                    ko: "저장하는 동안 이 탭을 열어 두세요.",
                }
            ),
        },
        failed: {
            title: text(
                "Import didn't finish",
                "Import nicht abgeschlossen",
                "La importación no terminó",
                "L'import ne s'est pas terminé",
                "A importação não terminou",
                {
                    it: "L'importazione non è terminata",
                    nl: "Import is niet afgerond",
                    ja: "インポートが完了しませんでした",
                    ko: "가져오기가 끝나지 않았어요",
                }
            ),
            retry: text("Retry", "Erneut versuchen", "Reintentar", "Réessayer", "Tentar novamente", {
                it: "Riprova",
                nl: "Opnieuw proberen",
                ja: "再試行",
                ko: "다시 시도",
            }),
        },
    },
    key: "dashboard-import-app",
} satisfies Dictionary;

export default dashboardImportApp;
