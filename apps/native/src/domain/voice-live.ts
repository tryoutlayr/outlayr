import { RECURRING_TYPE } from "@outlayr/money/recurrence";
import type { RecurringType } from "@outlayr/money/recurrence";

import type { Language } from "@/i18n/languages";

import { roundToMinorUnits } from "./money";
import { localIsoDate, spokenDateToLocal } from "./voice-entry";
import type { AccountCandidate, CategoryCandidate, ResolvedRecurrence } from "./voice-entry";

/** `[start, end)` is a char span of the text that was parsed. */
export interface Found<T> {
    end: number;
    start: number;
    value: T;
}

export interface LiveDraft {
    accountId: Found<string> | null;
    amount: Found<number> | null;
    categoryId: Found<string> | null;
    currency: Found<string> | null;
    date: Found<Date> | null;
    fromAccountId: Found<string> | null;
    income: Found<boolean> | null;
    kind: Found<"entry" | "transfer"> | null;
    recurrence: Found<ResolvedRecurrence> | null;
    toAccountId: Found<string> | null;
}

export interface LiveContext {
    accounts: readonly AccountCandidate[];
    categories: readonly CategoryCandidate[];
    /** Rounds an amount whose currency was not spoken. */
    currency: string;
    language: Language;
    now: Date;
}

export interface LiveParseOptions {
    /** The transcript is complete, so a trailing number, name or cue no longer waits for the next word. */
    final?: boolean;
}

type DecimalMark = "." | ",";

interface Lexicon {
    cadences: readonly { re: RegExp; type: RecurringType }[];
    days: readonly { ago: number; re: RegExp }[];
    decimal: DecimalMark;
    every: RegExp;
    expense: RegExp;
    from: ReadonlySet<string>;
    /** Particles that follow a name, since Japanese and Korean put the role after it. */
    fromAfter: readonly string[];
    future: { after: RegExp; before: RegExp };
    income: RegExp;
    skip: ReadonlySet<string>;
    skipAfter: readonly string[];
    to: ReadonlySet<string>;
    toAfter: readonly string[];
    transferStrong: RegExp;
    transferWeak: RegExp;
    /** Sunday first, like `Date#getDay`. */
    weekdays: readonly RegExp[];
}

// CJK scripts run together without spaces, so a word boundary next to one of these always counts.
const CJK = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}ー]/u;

// Cues are matched on folded text, so they carry no accents; a space stands for any run of spaces.
const phrase = (...alternatives: string[]) =>
    new RegExp(
        `(?<!(?!${CJK.source})[\\p{L}\\p{N}])(?:${alternatives.join("|").replaceAll(" ", "\\s+")})(?!(?!${CJK.source})[\\p{L}\\p{N}])`,
        "u"
    );

const NEVER = /(?!)/u;

// CJK cues sit flush against digits, names and particles ("5000移した", "Netflix毎月"), so they match anywhere.
const cjkPhrase = (...alternatives: string[]) => new RegExp(alternatives.join("|"), "u");

const EN = {
    cadences: [
        { re: phrase("daily", "per day", "(?<!for )a day(?! ago)"), type: RECURRING_TYPE.daily },
        { re: phrase("weekly", "per week", "(?<!for )a week(?! ago)"), type: RECURRING_TYPE.weekly },
        { re: phrase("monthly", "per month", "(?<!for )a month(?! ago)"), type: RECURRING_TYPE.monthly },
        { re: phrase("yearly", "annually", "per year", "(?<!for )a year(?! ago)"), type: RECURRING_TYPE.yearly },
    ],
    days: [
        { ago: 0, re: phrase("today") },
        { ago: 1, re: phrase("yesterday") },
        { ago: 2, re: phrase("day before yesterday") },
    ],
    decimal: ".",
    every: phrase("(?:every|each) (?:(\\d+|other) )?(day|week|month|year)s?"),
    expense: phrase("paid(?! me)", "spent", "bought", "purchased"),
    from: new Set(["from"]),
    fromAfter: [],
    future: { after: NEVER, before: /(?:next|this\s+coming)\s*$/u },
    income: phrase(
        "got paid",
        "get paid",
        "was paid",
        "been paid",
        "paid me",
        "received?",
        "salary",
        "paycheck",
        "earned",
        "income",
        "refund(?:ed)?",
        "reimbursed",
        "reimbursement",
        "bonus",
        "sold"
    ),
    skip: new Set(["my", "the", "account", "card", "wallet"]),
    skipAfter: [],
    to: new Set(["to", "into"]),
    toAfter: [],
    transferStrong: phrase("mov(?:e|ed|ing)", "transfer(?:red|ring)?"),
    transferWeak: phrase("sent", "send(?:ing)?"),
    weekdays: ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"].map((day) => phrase(day)),
} as const satisfies Lexicon;

const ES = {
    cadences: [
        { re: phrase("diario", "diaria", "diariamente"), type: RECURRING_TYPE.daily },
        { re: phrase("semanal(?:es|mente)?", "a la semana", "por semana"), type: RECURRING_TYPE.weekly },
        { re: phrase("mensual(?:es|mente)?", "al mes", "por mes"), type: RECURRING_TYPE.monthly },
        { re: phrase("anual(?:es|mente)?", "al ano", "por ano"), type: RECURRING_TYPE.yearly },
    ],
    days: [
        { ago: 0, re: phrase("hoy") },
        { ago: 1, re: phrase("ayer", "anoche") },
        { ago: 2, re: phrase("anteayer", "antier", "antes de ayer") },
    ],
    decimal: ",",
    every: phrase("(?:cada|todos los|todas las) (?:(\\d+) )?(dia|semana|mes|ano)(?:s|es)?"),
    expense: phrase("gaste", "gastamos", "pague", "pagamos", "compre", "compramos", "me cobraron"),
    from: new Set(["de", "del", "desde"]),
    fromAfter: [],
    future: { after: /^\s*(?:que\s+viene|proximo|siguiente)/u, before: /(?:proximo|proxima)\s*$/u },
    income: phrase(
        "me pag(?:aron|o|an|aban)",
        "recibi",
        "recibimos",
        "cobre",
        "cobramos",
        "me depositaron",
        "me ingresaron",
        "me transfirieron",
        "me mandaron",
        "me enviaron",
        "me abonaron",
        "me devolvieron",
        "sueldo",
        "salario",
        "nomina",
        "ingresos?",
        "reembolso",
        "vendi",
        "gane"
    ),
    skip: new Set(["mi", "la", "el", "cuenta", "tarjeta", "billetera", "cartera"]),
    skipAfter: [],
    to: new Set(["a", "al", "para", "hacia"]),
    toAfter: [],
    transferStrong: phrase(
        "transferi",
        "transferir",
        "transferimos",
        "movi",
        "mover",
        "movimos",
        "traslade",
        "trasladar"
    ),
    transferWeak: phrase("pase", "pasar", "pasamos", "mande", "mandar", "envie", "enviar", "enviamos"),
    weekdays: ["domingo", "lunes", "martes", "miercoles", "jueves", "viernes", "sabado"].map((day) => phrase(day)),
} as const satisfies Lexicon;

const PT = {
    cadences: [
        { re: phrase("diario", "diaria", "diariamente", "por dia"), type: RECURRING_TYPE.daily },
        { re: phrase("semanal", "semanais", "semanalmente", "por semana"), type: RECURRING_TYPE.weekly },
        { re: phrase("mensal", "mensais", "mensalmente", "por mes", "ao mes"), type: RECURRING_TYPE.monthly },
        { re: phrase("anual", "anuais", "anualmente", "por ano", "ao ano"), type: RECURRING_TYPE.yearly },
    ],
    days: [
        { ago: 0, re: phrase("hoje") },
        { ago: 1, re: phrase("ontem") },
        { ago: 2, re: phrase("anteontem", "antes de ontem") },
    ],
    decimal: ",",
    every: phrase("(?:cada|todo|toda|todos os|todas as) (?:(\\d+) )?(dia|semana|mes|ano)(?:s|es)?"),
    expense: phrase("gastei", "paguei", "comprei", "gastamos", "pagamos", "compramos", "me cobraram"),
    from: new Set(["de", "da", "do", "das", "dos", "desde"]),
    fromAfter: [],
    future: { after: /^\s*(?:que\s+vem|proxima|proximo|seguinte)/u, before: /(?:proximo|proxima)\s*$/u },
    income: phrase(
        "recebi",
        "recebemos",
        "me pagaram",
        "me pagou",
        "me depositaram",
        "me transferiram",
        "me mandaram",
        "me enviaram",
        "me devolveram",
        "salario",
        "ganhei",
        "vendi",
        "reembolso",
        "rendimento"
    ),
    skip: new Set(["minha", "meu", "o", "conta", "cartao", "carteira"]),
    skipAfter: [],
    to: new Set(["para", "pra", "a", "ao"]),
    toAfter: [],
    transferStrong: phrase("transferi", "transferir", "transferimos", "movi", "mover", "movemos"),
    transferWeak: phrase("passei", "passar", "mandei", "mandar", "enviei", "enviar"),
    weekdays: [
        "domingo",
        "segunda(?:-feira)?",
        "terca(?:-feira)?",
        "quarta(?:-feira)?",
        "quinta(?:-feira)?",
        "sexta(?:-feira)?",
        "sabado",
    ].map((day) => phrase(day)),
} as const satisfies Lexicon;

const FR = {
    cadences: [
        { re: phrase("quotidien(?:ne)?", "par jour"), type: RECURRING_TYPE.daily },
        { re: phrase("hebdomadaire", "par semaine"), type: RECURRING_TYPE.weekly },
        { re: phrase("mensuel(?:le)?", "mensuellement", "par mois"), type: RECURRING_TYPE.monthly },
        { re: phrase("annuel(?:le)?", "annuellement", "par an"), type: RECURRING_TYPE.yearly },
    ],
    days: [
        { ago: 0, re: phrase("aujourd['’]hui") },
        { ago: 1, re: phrase("hier") },
        { ago: 2, re: phrase("avant(?:-|\\s+)hier") },
    ],
    decimal: ",",
    every: phrase("(?:chaque|tous les|toutes les) (?:(\\d+) )?(jour|semaine|mois|annee|an)s?"),
    expense: phrase("depense", "achete", "paye(?! par)"),
    from: new Set(["de", "du", "des", "depuis"]),
    fromAfter: [],
    future: { after: /^\s*(?:prochain|prochaine)/u, before: NEVER },
    income: phrase(
        "j['’]ai recu",
        "(?:on )?m['’](?:a|ont) (?:paye|vire|verse)",
        "salaire",
        "gagne",
        "vendu",
        "rembourse",
        "remboursement",
        "revenus?",
        "recu"
    ),
    skip: new Set(["mon", "ma", "le", "la", "l", "compte", "carte", "portefeuille"]),
    skipAfter: [],
    to: new Set(["a", "au", "aux", "vers", "dans", "sur", "pour"]),
    toAfter: [],
    transferStrong: phrase("transfer(?:e|er)", "vire", "virer", "deplace", "deplacer"),
    transferWeak: phrase("envoye", "envoyer"),
    weekdays: ["dimanche", "lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi"].map((day) => phrase(day)),
} as const satisfies Lexicon;

const DE = {
    cadences: [
        { re: phrase("taglich", "pro tag"), type: RECURRING_TYPE.daily },
        { re: phrase("wochentlich", "pro woche"), type: RECURRING_TYPE.weekly },
        { re: phrase("monatlich", "pro monat", "im monat"), type: RECURRING_TYPE.monthly },
        { re: phrase("jahrlich", "pro jahr", "im jahr"), type: RECURRING_TYPE.yearly },
    ],
    days: [
        { ago: 0, re: phrase("heute") },
        { ago: 1, re: phrase("gestern") },
        { ago: 2, re: phrase("vorgestern") },
    ],
    decimal: ",",
    every: phrase("(?:jede[nsmr]?|alle) (?:(\\d+|zwei|zweite[nsmr]?) )?(tag|woche|monat|jahr)(?:e|en|n|s)?"),
    expense: phrase("ausgegeben", "gekauft", "eingekauft", "bezahlt", "bezahlte", "gezahlt", "kaufte", "zahlte"),
    from: new Set(["von", "vom", "aus"]),
    fromAfter: [],
    future: {
        after: /^\s*(?:(?:nachste|kommende)[nsmr]?\s+woche|in\s+einer\s+woche)/u,
        before: /(?:nachste|kommende)[nsmr]?\s*$/u,
    },
    income: phrase(
        "mir (?:\\S+ ){0,6}(?:uberweisen|uberwiesen|uberweist|ausgezahlt|bezahlt|gezahlt|gutgeschrieben)",
        "bekommen",
        "bekam",
        "erhalten",
        "erhielt",
        "gehalt",
        "lohn",
        "verdient",
        "verkauft",
        "verkaufte",
        "zuruckerstattet",
        "zuruckgezahlt",
        "ruckerstattung",
        "ruckzahlung",
        "erstattung",
        "erstattet",
        "einnahmen?",
        "einkommen",
        "bonus"
    ),
    skip: new Set([
        "mein",
        "meine",
        "meinem",
        "meinen",
        "meiner",
        "das",
        "die",
        "der",
        "dem",
        "den",
        "konto",
        "karte",
        "wallet",
    ]),
    skipAfter: [],
    to: new Set(["an", "auf", "nach", "zu", "zum", "zur", "in", "ins"]),
    toAfter: [],
    transferStrong: phrase(
        "(?<!\\bmir (?:\\S+ ){0,6})uberweis(?:e|en|t)",
        "(?<!\\bmir (?:\\S+ ){0,6})uberwiesen",
        "umgebucht",
        "umbuch(?:e|en|t|ung)",
        "verschoben",
        "verschieb(?:e|en|t)",
        "ubertrag(?:e|en|t)"
    ),
    transferWeak: phrase("geschickt", "schick(?:e|en|t)", "gesendet", "send(?:e|en|et)"),
    weekdays: ["sonntag", "montag", "dienstag", "mittwoch", "donnerstag", "freitag", "samstag|sonnabend"].map((day) =>
        phrase(day)
    ),
} as const satisfies Lexicon;

// JA and KO have no app `Language` yet, so they stay out of `LEXICONS`; adding the language later forces the mapping.
const JA = {
    cadences: [
        { re: cjkPhrase("毎日"), type: RECURRING_TYPE.daily },
        { re: cjkPhrase("毎週"), type: RECURRING_TYPE.weekly },
        { re: cjkPhrase("毎月", "月額"), type: RECURRING_TYPE.monthly },
        { re: cjkPhrase("毎年", "年額"), type: RECURRING_TYPE.yearly },
    ],
    days: [
        { ago: 0, re: cjkPhrase("今日", "きょう") },
        { ago: 1, re: cjkPhrase("昨日", "きのう") },
        { ago: 2, re: cjkPhrase("一昨日", "おととい") },
    ],
    decimal: ".",
    // The lookbehind leaves 十二週間 unset rather than reading every 2 weeks.
    every: /(?<![一二三四五六七八九十百千])(\d+|[一二三四五六七八九十])\s*(日|週間?|か月|ヶ月|カ月|年)(?:ごと|おき)/u,
    expense: cjkPhrase("払った", "払いました", "支払", "買った", "買いました", "使った", "使いました"),
    from: new Set<string>(),
    fromAfter: ["から"],
    future: { after: NEVER, before: /(?:来週の?|次の)\s*$/u },
    income: cjkPhrase(
        "給料",
        "給与",
        "収入",
        "入金",
        "もらった",
        "もらいました",
        "受け取",
        "振り込まれ",
        "売った",
        "ボーナス",
        "返金"
    ),
    skip: new Set<string>(),
    skipAfter: ["の", "カード", "口座"],
    to: new Set<string>(),
    toAfter: ["に", "へ"],
    transferStrong: cjkPhrase("移し(?:た|ま)", "移動し", "振り替え"),
    // Nouns like 移動 and 振替 also name fees ("移動費"), so they need an account role first.
    transferWeak: cjkPhrase(
        "送金(?!\\s*手数料)",
        "振り込ん",
        "振り込み(?!\\s*手数料)",
        "振込(?!ま|\\s*手数料)",
        "移動(?!費)",
        "振替(?!\\s*手数料)"
    ),
    weekdays: ["日曜日?", "月曜日?", "火曜日?", "水曜日?", "木曜日?", "金曜日?", "土曜日?"].map((day) =>
        cjkPhrase(day)
    ),
} as const satisfies Lexicon;

const KO = {
    cadences: [
        { re: cjkPhrase("매일"), type: RECURRING_TYPE.daily },
        { re: cjkPhrase("매주"), type: RECURRING_TYPE.weekly },
        { re: cjkPhrase("매달", "매월"), type: RECURRING_TYPE.monthly },
        { re: cjkPhrase("매년", "매해"), type: RECURRING_TYPE.yearly },
    ],
    days: [
        { ago: 0, re: cjkPhrase("오늘") },
        { ago: 1, re: cjkPhrase("어제") },
        { ago: 2, re: cjkPhrase("그저께", "그제") },
    ],
    decimal: ".",
    every: /(?<!\p{L})(\d+|한|두|세|네|다섯|여섯|일곱|여덟|아홉|열)\s*(일|주|개월|달|년)\s*마다/u,
    expense: cjkPhrase("썼", "샀", "냈", "결제", "지불"),
    from: new Set<string>(),
    fromAfter: ["에서", "부터"],
    future: { after: NEVER, before: /(?:다음\s*주|담주)\s*$/u },
    income: cjkPhrase("월급", "급여", "수입", "입금됐", "입금되었", "들어왔", "받았", "환불", "팔았", "보너스"),
    skip: new Set<string>(),
    skipAfter: ["카드", "계좌", "통장"],
    to: new Set<string>(),
    toAfter: ["으로", "에게", "한테", "에", "로"],
    transferStrong: cjkPhrase("이체했", "이체해", "이체할", "옮겼", "옮겨"),
    // A bare 이체 also names a fee ("이체 수수료"), so it needs an account role first.
    transferWeak: cjkPhrase("이체(?!\\s*수수료)", "송금(?!\\s*수수료)", "보냈"),
    weekdays: ["일요일", "월요일", "화요일", "수요일", "목요일", "금요일", "토요일"].map((day) => cjkPhrase(day)),
} as const satisfies Lexicon;

const LEXICONS = {
    en: EN,
    de: DE,
    es: ES,
    "es-ES": ES,
    fr: FR,
    pt: PT,
    "pt-PT": PT,
} as const satisfies Record<Language, Lexicon>;

const ALL_LEXICONS: readonly Lexicon[] = [...new Set([...Object.values(LEXICONS), JA, KO])];

// A symbol or ISO code also reads before the number ("$20", "usd 20"); a word only after it ("20 dolares").
const SYMBOL_CURRENCY: ReadonlyMap<string, string> = new Map([
    ["$", "USD"],
    ["us$", "USD"],
    ["usd", "USD"],
    ["€", "EUR"],
    ["eur", "EUR"],
    ["£", "GBP"],
    ["gbp", "GBP"],
    ["r$", "BRL"],
    ["brl", "BRL"],
    ["bs", "VES"],
    ["ves", "VES"],
    ["mxn", "MXN"],
    ["cad", "CAD"],
    ["usdt", "USDT"],
    ["usdc", "USDC"],
    ["¥", "JPY"],
    ["￥", "JPY"],
    ["₩", "KRW"],
    ["jpy", "JPY"],
    ["krw", "KRW"],
]);

const WORD_CURRENCY: ReadonlyMap<string, string> = new Map([
    ["dollar", "USD"],
    ["dollars", "USD"],
    ["bucks", "USD"],
    ["dolar", "USD"],
    ["dolares", "USD"],
    ["euro", "EUR"],
    ["euros", "EUR"],
    ["pound", "GBP"],
    ["pfund", "GBP"],
    ["pounds", "GBP"],
    ["real", "BRL"],
    ["reais", "BRL"],
    ["bolivar", "VES"],
    ["bolivares", "VES"],
    ["bolivars", "VES"],
    ["tether", "USDT"],
    ["円", "JPY"],
    ["엔", "JPY"],
    ["ウォン", "KRW"],
    ["원", "KRW"],
    ["ドル", "USD"],
    ["달러", "USD"],
    ["ユーロ", "EUR"],
    ["유로", "EUR"],
]);

const MULTIPLIER: ReadonlyMap<string, number> = new Map([
    ["k", 1000],
    ["mil", 1000],
    ["tausend", 1000],
    ["thousand", 1000],
    ["lucas", 1000],
    ["luca", 1000],
    ["million", 1_000_000],
    ["millions", 1_000_000],
    ["millon", 1_000_000],
    ["millones", 1_000_000],
    ["millionen", 1_000_000],
    ["milhao", 1_000_000],
    ["milhoes", 1_000_000],
    ["千", 1000],
    ["천", 1000],
    ["万", 10_000],
    ["萬", 10_000],
    ["만", 10_000],
    ["億", 100_000_000],
    ["억", 100_000_000],
]);

// A number followed by one of these is a clock time or a duration, never money.
const NOT_MONEY_AFTER: ReadonlySet<string> = new Set([
    "am",
    "pm",
    "h",
    "hs",
    "hr",
    "hrs",
    "hora",
    "horas",
    "hour",
    "hours",
    "heure",
    "heures",
    "uhr",
    "min",
    "mins",
    "minute",
    "minutes",
    "minuto",
    "minutos",
    "dia",
    "dias",
    "day",
    "days",
    "semana",
    "semanas",
    "week",
    "weeks",
    "mes",
    "meses",
    "month",
    "months",
    "ano",
    "anos",
    "year",
    "years",
    "jour",
    "jours",
    "semaine",
    "semaines",
    "mois",
    "an",
    "ans",
    "annee",
    "annees",
    "stunde",
    "stunden",
    "minuten",
    "tag",
    "tage",
    "tagen",
    "woche",
    "wochen",
    "monat",
    "monate",
    "monaten",
    "jahr",
    "jahre",
    "jahren",
    "時",
    "時間",
    "分",
    "日",
    "週",
    "週間",
    "月",
    "ヶ月",
    "か月",
    "カ月",
    "年",
    "歳",
    "人",
    "個",
    "回",
    "시",
    "시간",
    "분",
    "일",
    "주",
    "개월",
    "달",
    "월",
    "년",
    "살",
    "명",
    "개",
    "번",
    "층",
    "階",
]);

const ORDINAL_SUFFIX: ReadonlySet<string> = new Set(["th", "st", "nd", "rd", "er", "eme", "o", "a"]);

const MONTHS: ReadonlySet<string> = new Set([
    "january",
    "february",
    "march",
    "april",
    "june",
    "july",
    "august",
    "september",
    "october",
    "november",
    "december",
    "enero",
    "febrero",
    "marzo",
    "abril",
    "mayo",
    "junio",
    "julio",
    "agosto",
    "septiembre",
    "setiembre",
    "octubre",
    "noviembre",
    "diciembre",
    "janeiro",
    "fevereiro",
    "maio",
    "junho",
    "julho",
    "setembro",
    "outubro",
    "novembro",
    "dezembro",
    "janvier",
    "fevrier",
    "mars",
    "avril",
    "mai",
    "juin",
    "juillet",
    "aout",
    "septembre",
    "octobre",
    "novembre",
    "decembre",
    "januar",
    "februar",
    "marz",
    "juni",
    "juli",
    "oktober",
    "dezember",
    "jan",
    "feb",
    "apr",
    "aug",
    "sept",
    "oct",
    "dec",
]);

const OF_WORDS: ReadonlySet<string> = new Set(["de", "del", "of"]);
const DAY_BEFORE: ReadonlySet<string> = new Set(["dia", "day", "at", "las", "as", "el", "le", "am"]);
const YEAR_BEFORE: ReadonlySet<string> = new Set([...OF_WORDS, "in", "year", "ano", "an", "annee"]);

const NUMBER = /\d{1,3}(?:[   ]\d{3}(?!\d))+(?:[.,]\d+)?|\d+(?:[.,]\d+)*/gu;
const GROUP_SPACES = /[   ]/g;
const WORD_CHAR = /[\p{L}\p{N}]/u;
const DIGIT = /\d/;
const ASCII_ONLY = /^\p{ASCII}*$/u;
const COMBINING_MARKS = /(?![゙゚])\p{M}/gu;
const WORD_AFTER = /([  ]?)(\p{L}+|[$€£¥￥₩])/uy;
const WORD_BEFORE = /(\p{L}+)[  ]?$/u;
const SYMBOL_BEFORE = /(r\$|us\$|[$€£¥￥₩]|\p{L}+)\.?[  ]?$/u;
const WORDS_BEFORE = /(?:\p{L}+\s+){1,3}$/u;
const WHITESPACE = /\s+/;
const LETTER_RUN = /\p{L}+/gu;
const GROUP_HEAD = /^\d{1,3}$/;
const GROUP_REST = /^\d{3}$/;

const CJK_NUMERALS: ReadonlyMap<string, number> = new Map([
    ["〇", 0],
    ["零", 0],
    ["一", 1],
    ["二", 2],
    ["三", 3],
    ["四", 4],
    ["五", 5],
    ["六", 6],
    ["七", 7],
    ["八", 8],
    ["九", 9],
    ["일", 1],
    ["이", 2],
    ["삼", 3],
    ["사", 4],
    ["오", 5],
    ["육", 6],
    ["칠", 7],
    ["팔", 8],
    ["구", 9],
]);

const CJK_SMALL_UNITS: ReadonlyMap<string, number> = new Map([
    ["十", 10],
    ["百", 100],
    ["千", 1000],
    ["십", 10],
    ["백", 100],
    ["천", 1000],
]);

const CJK_BIG_UNITS: ReadonlyMap<string, number> = new Map([
    ["万", 10_000],
    ["萬", 10_000],
    ["億", 100_000_000],
    ["兆", 1_000_000_000_000],
    ["만", 10_000],
    ["억", 100_000_000],
    ["조", 1_000_000_000_000],
]);

const CJK_NUMERAL_CHARS = "〇零一二三四五六七八九일이삼사오육칠팔구";
const CJK_SMALL_CHARS = "十百千십백천";
const CJK_BIG_CHARS = "万萬億兆만억조";
const CJK_NUMBER_CHARS = `${CJK_NUMERAL_CHARS}${CJK_SMALL_CHARS}${CJK_BIG_CHARS}`;
const CJK_TOKEN_START = new RegExp(`\\d+(?:[.,]\\d+)*|[${CJK_NUMBER_CHARS}]`, "gu");
const CJK_TOKEN_AT = new RegExp(`([ \u00A0]?)(\\d+(?:[.,]\\d+)*|[${CJK_NUMBER_CHARS}])`, "uy");
const SPACE_CHAR = /\s/u;

type CjkKind = "big" | "digit" | "numeral" | "small";

// A digit only takes a unit after it, so "3일" is a date and not 31.
const CJK_FOLLOWS: Record<CjkKind, ReadonlySet<CjkKind>> = {
    big: new Set(["digit", "numeral", "small"]),
    digit: new Set(["big", "small"]),
    numeral: new Set(["big", "numeral", "small"]),
    small: new Set(["big", "digit", "numeral", "small"]),
};

interface CjkToken {
    end: number;
    kind: CjkKind;
    spaced: boolean;
    text: string;
}

function cjkKind(text: string): CjkKind {
    if (DIGIT.test(text)) {
        return "digit";
    }
    if (CJK_NUMERALS.has(text)) {
        return "numeral";
    }
    return CJK_SMALL_UNITS.has(text) ? "small" : "big";
}

const HANGUL_LETTER = /\p{Script=Hangul}/u;
const YEN_OR_WON = /^[¥￥₩]$/u;
const HANGUL_CURRENCIES: readonly string[] = [...WORD_CURRENCY.keys()].filter((word) =>
    HANGUL_LETTER.test(word.charAt(0))
);

// 円です reads as one word after a number, so the longest token the word starts with wins.
const CJK_TOKENS: readonly string[] = [...new Set([...WORD_CURRENCY.keys(), ...MULTIPLIER.keys(), ...NOT_MONEY_AFTER])]
    .filter((token) => CJK.test(token.charAt(0)))
    .sort((a, b) => b.length - a.length);

/** Same length as `text`, so spans found in the folded copy index the original. */
function fold(text: string): string {
    if (ASCII_ONLY.test(text)) {
        return text.toLowerCase();
    }
    let folded = "";
    for (const char of text) {
        const lower = char.toLowerCase();
        const plain = lower.normalize("NFD").replaceAll(COMBINING_MARKS, "");
        if (plain.length === char.length) {
            folded += plain;
        } else {
            folded += lower.length === char.length ? lower : char;
        }
    }
    return folded;
}

// CJK letters join the word they sit in, so only a non-CJK letter or number ends a word.
const isWordChar = (char: string | undefined) => char !== undefined && WORD_CHAR.test(char) && !CJK.test(char);

const found = <T>(value: T, start: number, end: number): Found<T> => ({ end, start, value });

function isGrouped(digits: string, mark: string): boolean {
    const [head = "", ...rest] = digits.split(mark);
    return GROUP_HEAD.test(head) && rest.every((part) => GROUP_REST.test(part));
}

/** Both marks: the last is the decimal. One mark: a lone three-digit tail is a group only where that mark groups. */
function parseNumber(literal: string, decimal: DecimalMark): number | null {
    const compact = literal.replaceAll(GROUP_SPACES, "");
    const lastAt = Math.max(compact.lastIndexOf("."), compact.lastIndexOf(","));
    if (lastAt === -1) {
        return Number(compact);
    }
    const mark = compact.charAt(lastAt);
    const other = mark === "." ? "," : ".";
    const head = compact.slice(0, lastAt);
    const tail = compact.slice(lastAt + 1);
    if (compact.includes(other)) {
        return isGrouped(head, other) ? Number(`${head.replaceAll(other, "")}.${tail}`) : null;
    }
    if (head.includes(mark)) {
        return isGrouped(compact, mark) ? Number(compact.replaceAll(mark, "")) : null;
    }
    const groupMark = decimal === "." ? "," : ".";
    const looksGrouped = tail.length === 3 && head.length <= 3 && head !== "0" && mark === groupMark;
    return Number(looksGrouped ? `${head}${tail}` : `${head}.${tail}`);
}

interface AfterWord {
    attached: boolean;
    end: number;
    start: number;
    word: string;
}

function wordAfter(folded: string, at: number): AfterWord | null {
    WORD_AFTER.lastIndex = at;
    const match = WORD_AFTER.exec(folded);
    if (match === null) {
        return null;
    }
    const space = match[1] ?? "";
    const start = at + space.length;
    // "500円です" would be one word, so a CJK word is cut back to the longest token it starts with.
    const run = match[2] ?? "";
    const token = CJK.test(run.charAt(0)) ? CJK_TOKENS.find((known) => run.startsWith(known)) : undefined;
    // "5만큼" is "as much as 5", not 50,000.
    const multiplied =
        token !== undefined && MULTIPLIER.has(token) && hangulWordGoesOn(folded, start + token.length, token);
    const tokenEnd = start + (token?.length ?? 0);
    // "5000 원래" is "originally 5000"; a spaced 원 is the currency only before a particle.
    const notWon =
        space !== "" &&
        token !== undefined &&
        HANGUL_CURRENCIES.includes(token) &&
        HANGUL_LETTER.test(folded[tokenEnd] ?? "") &&
        !WON_FOLLOWERS.has(folded[tokenEnd] ?? "");
    const word = multiplied || notWon ? run : (token ?? run);
    return { attached: space === "", end: start + word.length, start, word };
}

const WON_FOLLOWERS: ReadonlySet<string> = new Set("에을이은도씩짜정으어만입");
const KANA_LETTER = /[\p{Script=Hiragana}\p{Script=Katakana}]/u;
const COUNTER_SUFFIXES: readonly string[] = [
    "마다",
    "에",
    "동안",
    "간",
    "째",
    "후",
    "전",
    "부터",
    "까지",
    "은",
    "는",
    "이",
    "도",
    "後",
    "前",
];

// "3일" and "3 일마다" are dates, but "5만 주유" and "5만 월요일" put a new word after the amount.
const notMoney = (folded: string, after: AfterWord) =>
    NOT_MONEY_AFTER.has(after.word) &&
    (after.attached ||
        !CJK.test(after.word.charAt(0)) ||
        !LETTER.test(folded[after.end] ?? "") ||
        KANA_LETTER.test(folded[after.end] ?? "") ||
        COUNTER_SUFFIXES.some((suffix) => folded.startsWith(suffix, after.end)));

const lastWord = (before: string) => WORD_BEFORE.exec(before)?.[1] ?? "";

interface AmountCandidate {
    currency: Found<string> | null;
    end: number;
    start: number;
    value: number;
}

function currencyAfter(after: AfterWord | null): Found<string> | null {
    if (after === null) {
        return null;
    }
    const code = SYMBOL_CURRENCY.get(after.word) ?? WORD_CURRENCY.get(after.word);
    return code === undefined ? null : found(code, after.start, after.end);
}

function currencyBefore(folded: string, start: number): Found<string> | null {
    const match = SYMBOL_BEFORE.exec(folded.slice(0, start));
    const word = match?.[1];
    const code = word === undefined ? undefined : SYMBOL_CURRENCY.get(word);
    if (match === null || word === undefined || code === undefined) {
        return null;
    }
    return found(code, match.index, match.index + word.length);
}

function looksLikeDate(folded: string, start: number, end: number, value: number, after: AfterWord | null): boolean {
    const nextWord = after === null ? null : wordAfter(folded, after.end);
    if (after !== null && MONTHS.has(after.word)) {
        return true;
    }
    if (after !== null && OF_WORDS.has(after.word) && nextWord !== null && MONTHS.has(nextWord.word)) {
        return true;
    }
    if (after === null && folded[end] === "." && Number.isInteger(value) && value <= 31) {
        const ordinalMonth = wordAfter(folded, end + 1);
        if (ordinalMonth !== null && MONTHS.has(ordinalMonth.word)) {
            return true;
        }
    }
    const previous = lastWord(folded.slice(0, start));
    if (MONTHS.has(previous)) {
        return true;
    }
    if (!Number.isInteger(value) || end - start > 4) {
        return false;
    }
    return value <= 31 ? DAY_BEFORE.has(previous) : value >= 1900 && value <= 2100 && YEAR_BEFORE.has(previous);
}

/** Chinese and Korean write "三千五百" for 3500: digits and small units add up, a big unit closes a section. */
function cjkValue(tokens: readonly CjkToken[]): number | null {
    let current: number | null = null;
    let section = 0;
    let total = 0;
    for (const { kind, text } of tokens) {
        if (kind === "digit") {
            // A run with CJK units is written the CJK way, where "." is the decimal mark.
            current = parseNumber(text, ".");
            if (current === null) {
                return null;
            }
        } else if (kind === "numeral") {
            current = (current ?? 0) * 10 + (CJK_NUMERALS.get(text) ?? 0);
        } else if (kind === "small") {
            section += (current ?? 1) * (CJK_SMALL_UNITS.get(text) ?? 0);
            current = null;
        } else {
            // 万 alone is 10,000, but 0万 stays 0.
            const coefficient = current === null && section === 0 ? 1 : section + (current ?? 0);
            total += coefficient * (CJK_BIG_UNITS.get(text) ?? 0);
            section = 0;
            current = null;
        }
    }
    return total + section + (current ?? 0);
}

// "만두", "백화점" and "오늘" start with a numeral letter, so one running into more Hangul is that word.
function hangulWordGoesOn(folded: string, at: number, text: string): boolean {
    const next = folded[at];
    return (
        HANGUL_LETTER.test(text) &&
        next !== undefined &&
        HANGUL_LETTER.test(next) &&
        !CJK_NUMBER_CHARS.includes(next) &&
        !HANGUL_CURRENCIES.some((word) => folded.startsWith(word, at))
    );
}

/** Spaces may sit between parts ("5만 3천 5백"), never after a bare numeral. */
function cjkTokensFrom(folded: string, first: CjkToken): CjkToken[] {
    const tokens = [first];
    for (let previous = first; ;) {
        CJK_TOKEN_AT.lastIndex = previous.end;
        const match = CJK_TOKEN_AT.exec(folded);
        const spaced = (match?.[1] ?? "") !== "";
        const text = match?.[2] ?? "";
        const kind = cjkKind(text);
        const end = CJK_TOKEN_AT.lastIndex;
        // 千百 is 1100, but a small unit after a smaller one starts a new number.
        const ascending =
            kind === "small" &&
            previous.kind === "small" &&
            (CJK_SMALL_UNITS.get(text) ?? 0) >= (CJK_SMALL_UNITS.get(previous.text) ?? 0);
        if (
            match === null ||
            !CJK_FOLLOWS[previous.kind].has(kind) ||
            (spaced && previous.kind === "numeral") ||
            ascending ||
            hangulWordGoesOn(folded, end, text)
        ) {
            return tokens;
        }
        previous = { end, kind, spaced, text };
        tokens.push(previous);
    }
}

// A trailing numeral or spaced digit stays only with a currency in front and no letter right after it.
function endsLoose(last: CjkToken | undefined, unpriced: boolean, folded: string): boolean {
    const loose = last !== undefined && (last.kind === "numeral" || (last.kind === "digit" && last.spaced));
    return loose && (unpriced || LETTER.test(folded[last.end] ?? ""));
}

/** A run of CJK numerals owns the digits it spans even when it is not used as an amount. */
interface CjkRunAmount {
    candidate: AmountCandidate | null;
    span: Occurrence;
}

function cjkRunAmounts(folded: string, final: boolean): CjkRunAmount[] {
    const amounts: CjkRunAmount[] = [];
    let scanned = 0;
    for (const match of folded.matchAll(CJK_TOKEN_START)) {
        const start = match.index;
        if (start < scanned) {
            continue;
        }
        const [text] = match;
        const firstEnd = start + text.length;
        if (hangulWordGoesOn(folded, firstEnd, text)) {
            scanned = firstEnd;
            continue;
        }
        const tokens = cjkTokensFrom(folded, { end: firstEnd, kind: cjkKind(text), spaced: false, text });
        scanned = tokens.at(-1)?.end ?? scanned;
        const prefix = currencyBefore(folded, start);
        const suffix = currencyAfter(wordAfter(folded, scanned));
        // "5만 이체", "5万三井住友" and "5万 2週間" end on the start of the next word, not on part of the amount.
        if (suffix === null) {
            while (endsLoose(tokens.at(-1), prefix === null, folded)) {
                tokens.pop();
            }
        }
        const [head] = tokens;
        const end = tokens.at(-1)?.end;
        if (head === undefined || end === undefined || tokens.every((token) => token.kind === "digit")) {
            continue;
        }
        const before = folded[start - 1];
        const hasUnit = tokens.some((token) => token.kind === "small" || token.kind === "big");
        // Korean spaces its words, so a numeral inside one ("인천", "매일") or a lone 사 or 오 ("사원") is no number.
        const hangulWord = HANGUL_LETTER.test(head.text) && ((before !== undefined && LETTER.test(before)) || !hasUnit);
        const value = cjkValue(tokens);
        if (isWordChar(before) || hangulWord || value === null || !(value > 0)) {
            continue;
        }
        const after = wordAfter(folded, end);
        const currency = currencyAfter(after) ?? prefix;
        const rejected = after !== null && notMoney(folded, after);
        // "5万" may still become "5万円" and "5만 오" become "5만 오천", so a bare run at the tail waits.
        const waiting = currency === null && !final && folded.slice(scanned).trim() === "";
        // A run that starts with a numeral needs its currency, or 一緒, 十分 and 千葉 would become amounts.
        // A spaced Korean word like "오천" is a number on its own, as "5000" would be.
        const standalone = HANGUL_LETTER.test(head.text) && !LETTER.test(folded[end] ?? "");
        const usable = !rejected && !waiting && (head.kind === "digit" || currency !== null || standalone);
        amounts.push({ candidate: usable ? { currency, end, start, value } : null, span: { end, start } });
    }
    return amounts;
}

// "1,200円" is written the Japanese way whatever the app language, so "." is its decimal mark.
function writtenDecimal(folded: string, currency: Found<string> | null, decimal: DecimalMark): DecimalMark {
    const text = currency === null ? "" : folded.slice(currency.start, currency.end);
    return CJK.test(text) || YEN_OR_WON.test(text) ? "." : decimal;
}

function amountCandidates(folded: string, decimal: DecimalMark, final: boolean): AmountCandidate[] {
    const candidates: AmountCandidate[] = [];
    const runs: Occurrence[] = [];
    for (const { candidate, span } of cjkRunAmounts(folded, final)) {
        runs.push(span);
        if (candidate !== null) {
            candidates.push(candidate);
        }
    }
    for (const match of folded.matchAll(NUMBER)) {
        const [literal] = match;
        const start = match.index;
        let end = start + literal.length;
        if (runs.some((run) => start >= run.start && start < run.end)) {
            continue;
        }
        const before = folded[start - 1];
        const next = folded[end];
        if (isWordChar(before) || before === ":" || before === "/" || next === "/" || next === "%") {
            continue;
        }
        if (next === ":" && DIGIT.test(folded[end + 1] ?? "")) {
            continue;
        }
        const dangling = (next === "." || next === ",") && end + 1 === folded.length;
        if (dangling && !final) {
            continue;
        }
        let after = wordAfter(folded, end);
        if (after !== null && (notMoney(folded, after) || (after.attached && ORDINAL_SUFFIX.has(after.word)))) {
            continue;
        }
        const multiplier = after === null ? undefined : MULTIPLIER.get(after.word);
        if (after !== null && multiplier !== undefined) {
            ({ end } = after);
            after = wordAfter(folded, end);
        }
        const currency = currencyAfter(after) ?? currencyBefore(folded, start);
        const value =
            (parseNumber(literal, writtenDecimal(folded, currency, decimal)) ?? Number.NaN) * (multiplier ?? 1);
        if (!(value > 0)) {
            continue;
        }
        const bare = multiplier === undefined && currency === null;
        // A bare tail may still become "20 mil" or "1.500", so it waits for the next word.
        if (bare && !final && folded.slice(end).trim() === "") {
            continue;
        }
        if (bare && looksLikeDate(folded, start, end, value, after)) {
            continue;
        }
        candidates.push({ currency, end, start, value });
    }
    return candidates.sort((a, b) => a.start - b.start);
}

interface NameEntry {
    /** Another name continues this one ("Banesco" and "Banesco USD"), so a match at the tail may still grow. */
    extended: boolean;
    id: string;
    /** Letters and digits only, with runs of one letter collapsed, one entry per squashed letter. */
    key: readonly string[];
    /** Accounts match across spacing and doubled letters; categories only as written. */
    loose: boolean;
    name: string;
}

interface Mention {
    end: number;
    id: string;
    start: number;
}

interface Occurrence {
    end: number;
    start: number;
}

interface Squashed {
    /** One entry per squashed letter, kept as a list so an astral letter cannot shift the offsets used in `runs`. */
    letters: readonly string[];
    /** One entry per squashed letter, listing where each occurrence of it sits in the folded text. */
    runs: Occurrence[][];
}

const foldName = (name: string) => fold(name).trim().split(WHITESPACE).join(" ");

const LETTER = /\p{L}/u;
const VOICED_MARK = /[\u3099\u309A]/u;
const KANA = /[\p{Script=Hiragana}\p{Script=Katakana}]/gu;

// CJK runs straight into digits ("カフェ500円"), so a digit beside a CJK letter still ends the word.
const endsWord = (outside: string | undefined, inside: string | undefined) =>
    !isWordChar(outside) || (outside !== undefined && DIGIT.test(outside) && inside !== undefined && CJK.test(inside));

/** Spaces and doubled letters drop out, so "Banca Amiga" and "BancaAmiga" become one key. */
function squash(text: string): Squashed {
    const letters: string[] = [];
    const runs: Occurrence[][] = [];
    for (let at = 0; at < text.length;) {
        const char = String.fromCodePoint(text.codePointAt(at) ?? 0);
        const end = at + char.length;
        const voicedFrom = runs.at(-1)?.at(-1);
        // A decomposed dakuten joins the kana before it, or ガスト would squash to カスト.
        if (VOICED_MARK.test(char) && voicedFrom !== undefined) {
            const voiced = `${letters.at(-1) ?? ""}${char}`.normalize("NFC");
            runs.at(-1)?.pop();
            if (runs.at(-1)?.length === 0) {
                runs.pop();
                letters.pop();
            }
            letters.push(voiced);
            runs.push([{ end, start: voicedFrom.start }]);
            at = end;
            continue;
        }
        for (const letter of char.normalize("NFD").replaceAll(COMBINING_MARKS, "").normalize("NFC").toLowerCase()) {
            if (!WORD_CHAR.test(letter)) {
                continue;
            }
            const run = runs.at(-1);
            // Digits stay apart ("Card 1" is not "Card 11"); only a doubled letter counts as one.
            if (LETTER.test(letter) && letters.at(-1) === letter && run !== undefined) {
                run.push({ end, start: at });
            } else {
                letters.push(letter);
                runs.push([{ end, start: at }]);
            }
        }
        at = end;
    }
    return { letters, runs };
}

// Spanish says b and v alike, so the transcriber writes "Vanesco" for an account named Banesco.
const betacism = (folded: string) => folded.replaceAll("v", "b");
const asSpoken = (folded: string) => folded;

const MIN_NAME_LENGTH = 2;

const sameKey = (a: readonly string[], b: readonly string[]) =>
    a.length === b.length && a.every((letter, at) => letter === b[at]);

const startsWithKey = (key: readonly string[], prefix: readonly string[]) =>
    prefix.length < key.length && prefix.every((letter, at) => letter === key[at]);

const matchesAt = (letters: readonly string[], key: readonly string[], at: number) =>
    key.every((letter, index) => letters[at + index] === letter);

// Duplicate names are no match, like `uniqueMatch`: a draft that could land on either is not filled unasked.
function prepareNames(
    rows: readonly { id: string; name: string | null }[],
    spoken: (folded: string) => string,
    loose: boolean
): NameEntry[] {
    const named = rows.flatMap((row) => {
        const name = row.name === null ? "" : spoken(foldName(row.name));
        const key = squash(name).letters;
        return (loose ? key.length : name.length) >= MIN_NAME_LENGTH ? [{ id: row.id, key, loose, name }] : [];
    });
    const same = (a: (typeof named)[number], b: (typeof named)[number]) =>
        loose ? sameKey(a.key, b.key) : a.name === b.name;
    const continues = (longer: (typeof named)[number], shorter: (typeof named)[number]) =>
        loose ? startsWithKey(longer.key, shorter.key) : longer.name.startsWith(`${shorter.name} `);
    return named
        .filter((row) => named.filter((other) => same(other, row)).length === 1)
        .map((row) => ({
            ...row,
            extended: named.some((other) => !same(other, row) && continues(other, row)),
        }))
        .sort((a, b) => (loose ? b.key.length - a.key.length : b.name.length - a.name.length));
}

const overlaps = (a: { end: number; start: number }, b: { end: number; start: number }) =>
    a.start < b.end && b.start < a.end;

// Longest first, so 에서 and 에게 win over 에.
const KOREAN_PARTICLES: readonly string[] = [
    "에게서",
    "한테서",
    "에서",
    "으로",
    "로",
    "에게",
    "한테",
    "에",
    "부터",
    "까지",
    "카드",
    "계좌",
    "통장",
    "은행",
    "이",
    "가",
    "은",
    "는",
    "을",
    "를",
    "의",
    "도",
    "랑",
    "하고",
    "와",
    "과",
    "만",
];

const particleAt = (folded: string, at: number) => KOREAN_PARTICLES.find((word) => folded.startsWith(word, at));

// Korean spaces its words, so a Hangul name ends only where a particle starts ("국민으로", not "국민연금").
function insideKoreanWord(folded: string, mention: Occurrence): boolean {
    const last = folded[mention.end - 1] ?? "";
    if (!HANGUL_LETTER.test(last)) {
        return false;
    }
    const joinedBefore = HANGUL_LETTER.test(folded[mention.start - 1] ?? "");
    let at = mention.end;
    // Particles may stack ("국민은행에서"), but the word must end there: "국민의힘" is a party, not the bank.
    for (let word = particleAt(folded, at); word !== undefined; word = particleAt(folded, at)) {
        at += word.length;
    }
    return joinedBefore || HANGUL_LETTER.test(folded[at] ?? "");
}

function findMentions(
    folded: string,
    entries: readonly NameEntry[],
    final: boolean,
    blocked: readonly { end: number; start: number }[] = []
): Mention[] {
    const haystack = squash(folded);
    const kept: Mention[] = [];
    const keep = (entry: NameEntry, mention: Mention) => {
        const wholeWord =
            endsWord(folded[mention.start - 1], folded[mention.start]) &&
            endsWord(folded[mention.end], folded[mention.end - 1]);
        const waiting = !final && entry.extended && mention.end === folded.length;
        const koreanWord = insideKoreanWord(folded, mention);
        const taken = [...kept, ...blocked].some((other) => overlaps(mention, other));
        if (wholeWord && !koreanWord && !waiting && !taken) {
            kept.push(mention);
        }
    };
    for (const entry of entries) {
        if (!entry.loose) {
            // A transcript may spell ガ as カ plus a separate dakuten, so the decomposed spelling matches too.
            for (const name of new Set([entry.name, entry.name.replaceAll(KANA, (kana) => kana.normalize("NFD"))])) {
                for (let at = folded.indexOf(name); at !== -1; at = folded.indexOf(name, at + 1)) {
                    keep(entry, { end: at + name.length, id: entry.id, start: at });
                }
            }
            continue;
        }
        for (let at = 0; at <= haystack.letters.length - entry.key.length; at += 1) {
            if (!matchesAt(haystack.letters, entry.key, at)) {
                continue;
            }
            const starts = haystack.runs[at];
            const ends = haystack.runs[at + entry.key.length - 1];
            if (starts === undefined || ends === undefined) {
                continue;
            }
            // A run that spans a space must start after it and end before the next word.
            const first =
                starts.toReversed().find((run) => !WORD_CHAR.test(folded[run.start - 1] ?? "")) ?? starts.at(-1);
            const last = ends.find((run) => !WORD_CHAR.test(folded[run.end] ?? "")) ?? ends.at(-1);
            if (first === undefined || last === undefined) {
                continue;
            }
            keep(entry, { end: last.end, id: entry.id, start: first.start });
        }
    }
    return [...kept].sort((a, b) => a.start - b.start);
}

const mentionFound = (mention: Mention) => found(mention.id, mention.start, mention.end);

/** One distinct id or nothing: two different accounts in an entry means the text is not settled. */
function onlyMention(mentions: readonly Mention[]): Found<string> | null {
    const [first] = mentions;
    return first !== undefined && mentions.every((mention) => mention.id === first.id) ? mentionFound(first) : null;
}

const longestFirst = (words: readonly string[]) => [...words].sort((a, b) => b.length - a.length);

const startsWithAt = (text: string, at: number, words: readonly string[]) =>
    longestFirst(words).find((word) => text.startsWith(word, at));

/** Japanese and Korean mark the role after the name, so a particle right after it wins over a word before it. */
function roleAfter(folded: string, end: number, lexicon: Lexicon): "from" | "to" | null {
    let at = end;
    for (;;) {
        while (folded[at] !== undefined && SPACE_CHAR.test(folded[at] ?? "")) {
            at += 1;
        }
        const skip = startsWithAt(folded, at, lexicon.skipAfter);
        if (skip === undefined) {
            break;
        }
        at += skip.length;
    }
    if (startsWithAt(folded, at, lexicon.fromAfter) !== undefined) {
        return "from";
    }
    return startsWithAt(folded, at, lexicon.toAfter) === undefined ? null : "to";
}

function roleOf(folded: string, start: number, end: number, lexicon: Lexicon): "from" | "to" | null {
    const after = roleAfter(folded, end, lexicon);
    if (after !== null) {
        return after;
    }
    const words = WORDS_BEFORE.exec(folded.slice(0, start))?.[0].trim().split(WHITESPACE) ?? [];
    for (const word of words.toReversed()) {
        if (lexicon.from.has(word)) {
            return "from";
        }
        if (lexicon.to.has(word)) {
            return "to";
        }
        if (!lexicon.skip.has(word)) {
            return null;
        }
    }
    return null;
}

function incomeOf(lexicon: Lexicon, folded: string, final: boolean): Found<boolean> | null {
    const income = lexicon.income.exec(folded);
    if (income !== null) {
        return found(true, income.index, income.index + income[0].length);
    }
    const expense = lexicon.expense.exec(folded);
    if (expense === null) {
        return null;
    }
    const end = expense.index + expense[0].length;
    // "paid" may still become "paid me", so an expense cue at the tail waits.
    return final || end < folded.length ? found(false, expense.index, end) : null;
}

function dateOf(lexicon: Lexicon, folded: string, now: Date, final: boolean): Found<Date> | null {
    const hits: { ago: number; end: number; start: number }[] = [];
    for (const { ago, re } of lexicon.days) {
        const match = re.exec(folded);
        if (match !== null) {
            hits.push({ ago, end: match.index + match[0].length, start: match.index });
        }
    }
    for (const [weekday, re] of lexicon.weekdays.entries()) {
        const match = re.exec(folded);
        if (match === null) {
            continue;
        }
        const end = match.index + match[0].length;
        // "lunes que viene" is ahead of us, so the word waits for what follows it.
        const mayBeFuture =
            (!final && end === folded.length) ||
            lexicon.future.before.test(folded.slice(0, match.index)) ||
            lexicon.future.after.test(folded.slice(end));
        if (!mayBeFuture) {
            hits.push({ ago: (now.getDay() - weekday + 7) % 7 || 7, end, start: match.index });
        }
    }
    const [first] = [...hits].sort((a, b) => a.start - b.start || b.end - a.end);
    if (first === undefined) {
        return null;
    }
    const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() - first.ago);
    return found(spokenDateToLocal(localIsoDate(day), now), first.start, first.end);
}

const CJK_UNITS: ReadonlyMap<string, RecurringType> = new Map([
    ["日", RECURRING_TYPE.daily],
    ["일", RECURRING_TYPE.daily],
    ["週", RECURRING_TYPE.weekly],
    ["주", RECURRING_TYPE.weekly],
    ["か", RECURRING_TYPE.monthly],
    ["ヶ", RECURRING_TYPE.monthly],
    ["カ", RECURRING_TYPE.monthly],
    ["개", RECURRING_TYPE.monthly],
    ["달", RECURRING_TYPE.monthly],
    ["年", RECURRING_TYPE.yearly],
    ["년", RECURRING_TYPE.yearly],
]);

function typeOfUnit(unit: string): RecurringType {
    if (unit.startsWith("jahr")) {
        return RECURRING_TYPE.yearly;
    }
    const cjk = CJK_UNITS.get(unit.charAt(0));
    if (cjk !== undefined) {
        return cjk;
    }
    switch (unit.charAt(0)) {
        case "d":
        case "t":
        case "j": {
            return RECURRING_TYPE.daily;
        }
        case "w":
        case "s": {
            return RECURRING_TYPE.weekly;
        }
        case "m": {
            return RECURRING_TYPE.monthly;
        }
        default: {
            return RECURRING_TYPE.yearly;
        }
    }
}

const SPOKEN_COUNTS: ReadonlyMap<string, number> = new Map([
    ...[..."一二三四五六七八九十"].map((numeral, at) => [numeral, at + 1] as const),
    ...["한", "두", "세", "네", "다섯", "여섯", "일곱", "여덟", "아홉", "열"].map(
        (count, at) => [count, at + 1] as const
    ),
]);

function countOf(count: string | undefined): number {
    if (count === undefined) {
        return 1;
    }
    return count === "other" || count.startsWith("zwei") ? 2 : (SPOKEN_COUNTS.get(count) ?? Number(count));
}

function recurrenceOf(lexicon: Lexicon, folded: string): Found<ResolvedRecurrence> | null {
    const hits: Found<ResolvedRecurrence>[] = [];
    const counted = lexicon.every.exec(folded);
    const count = counted?.[1];
    const unit = counted?.[2];
    if (counted !== null && unit !== undefined) {
        const coefficient = countOf(count);
        if (coefficient >= 1) {
            hits.push(found({ coefficient, type: typeOfUnit(unit) }, counted.index, counted.index + counted[0].length));
        }
    }
    for (const { re, type } of lexicon.cadences) {
        const match = re.exec(folded);
        if (match !== null) {
            hits.push(found({ coefficient: 1, type }, match.index, match.index + match[0].length));
        }
    }
    return [...hits].sort((a, b) => a.start - b.start)[0] ?? null;
}

const EMPTY_DRAFT: LiveDraft = {
    accountId: null,
    amount: null,
    categoryId: null,
    currency: null,
    date: null,
    fromAccountId: null,
    income: null,
    kind: null,
    recurrence: null,
    toAccountId: null,
};

const amountIn = (candidate: AmountCandidate | undefined, code: string) =>
    candidate === undefined ? null : found(roundToMinorUnits(candidate.value, code), candidate.start, candidate.end);

function sourceCurrency(accounts: LiveContext["accounts"], from: Mention | null): Found<string> | null {
    if (from === null) {
        return null;
    }
    const source = accounts.find((account) => account.id === from.id);
    return source === undefined ? null : found(source.currency, from.start, from.end);
}

function cueCount(lexicon: Lexicon, folded: string, words: readonly string[]): number {
    const cueWords = words.filter((word) => lexicon.skip.has(word) || lexicon.from.has(word) || lexicon.to.has(word));
    const phrases = [
        lexicon.expense,
        lexicon.income,
        lexicon.transferStrong,
        lexicon.transferWeak,
        lexicon.every,
        ...lexicon.days.map((day) => day.re),
        ...lexicon.cadences.map((cadence) => cadence.re),
        ...lexicon.weekdays,
    ];
    return cueWords.length + phrases.filter((re) => re.test(folded)).length;
}

const HANGUL = /\p{Script=Hangul}/gu;
const KANA_OR_HAN = /[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Han}ー]/gu;
const LATIN = /\p{Script=Latin}/gu;

function spokenLexicon(preferred: Lexicon, folded: string): Lexicon {
    const hangul = folded.match(HANGUL)?.length ?? 0;
    const kanaOrHan = folded.match(KANA_OR_HAN)?.length ?? 0;
    const cjkFirst = hangul >= kanaOrHan ? KO : JA;
    // Mostly CJK text with no cue yet still reads "1,200円" the CJK way; any cue then outvotes the script.
    let best = hangul + kanaOrHan > (folded.match(LATIN)?.length ?? 0) ? cjkFirst : preferred;
    const words = folded.match(LETTER_RUN) ?? [];
    let bestCount = cueCount(best, folded, words);
    for (const lexicon of ALL_LEXICONS) {
        const count = cueCount(lexicon, folded, words);
        if (count > bestCount) {
            best = lexicon;
            bestCount = count;
        }
    }
    return best;
}

function prepareReading(context: LiveContext, spoken: (folded: string) => string) {
    return {
        accounts: prepareNames(context.accounts, spoken, true),
        expenseCategories: prepareNames(
            context.categories.filter((category) => !category.income),
            spoken,
            false
        ),
        incomeCategories: prepareNames(
            context.categories.filter((category) => category.income),
            spoken,
            false
        ),
        spoken,
    };
}

// A bare spelled-out Hangul number may be a place ("이천"), so a digit amount wins over it.
function pickAmount(folded: string, chosen: readonly AmountCandidate[]): AmountCandidate | undefined {
    const spelled = (item: AmountCandidate) => item.currency === null && HANGUL_LETTER.test(folded[item.start] ?? "");
    return chosen.find((item) => item.currency !== null) ?? chosen.find((item) => !spelled(item)) ?? chosen[0];
}

/** Folds the user's names once; the returned function is cheap enough to run on every partial transcript. */
export function createLiveParser(context: LiveContext): (text: string, options?: LiveParseOptions) => LiveDraft {
    const preferred: Lexicon = LEXICONS[context.language];
    const plain = prepareReading(context, asSpoken);
    const withBetacism = prepareReading(context, betacism);
    const readingOf = (lexicon: Lexicon) => (lexicon === ES ? withBetacism : plain);

    return (text, { final = false } = {}) => {
        const folded = fold(text);
        const lexicon = spokenLexicon(preferred, folded);
        const { accounts, expenseCategories, incomeCategories, spoken } = readingOf(lexicon);
        const chosen = amountCandidates(folded, lexicon.decimal, final);
        const candidate = pickAmount(folded, chosen);
        const currency = candidate?.currency ?? null;
        const amount = amountIn(candidate, currency?.value ?? context.currency);
        const date = dateOf(lexicon, folded, context.now, final);
        const base: LiveDraft = { ...EMPTY_DRAFT, amount, currency, date };

        const strong = lexicon.transferStrong.exec(folded);
        const weak = strong === null ? lexicon.transferWeak.exec(folded) : null;
        const mentions = findMentions(spoken(folded), accounts, final);
        const roles = mentions.map((mention) => roleOf(folded, mention.start, mention.end, lexicon));
        const settledWeak = weak !== null && (roles.includes("from") || new Set(mentions.map((m) => m.id)).size > 1);
        const cue = strong ?? (settledWeak ? weak : null);

        if (cue !== null) {
            const loose = mentions.filter((_, index) => roles[index] === null);
            const from = mentions.find((_, index) => roles[index] === "from") ?? null;
            const to = mentions.find((_, index) => roles[index] === "to") ?? null;
            const bothLoose = from === null && to === null && loose.length === 2;
            const fromMention = bothLoose ? (loose[0] ?? null) : from;
            const toMention = bothLoose ? (loose[1] ?? null) : to;
            const sameAccount = fromMention !== null && fromMention.id === toMention?.id;
            const moved = currency ?? sourceCurrency(context.accounts, fromMention);
            return {
                ...base,
                amount: amountIn(candidate, moved?.value ?? context.currency),
                currency: moved,
                fromAccountId: fromMention === null ? null : mentionFound(fromMention),
                kind: found("transfer", cue.index, cue.index + cue[0].length),
                toAccountId: toMention === null || sameAccount ? null : mentionFound(toMention),
            };
        }
        if (weak !== null) {
            return base;
        }

        const income = incomeOf(lexicon, folded, final);
        const categories = findMentions(
            spoken(folded),
            income?.value === true ? incomeCategories : expenseCategories,
            final,
            mentions
        );
        const anchor = amount ?? income;
        return {
            ...base,
            accountId: onlyMention(mentions),
            categoryId: onlyMention(categories),
            income,
            kind: anchor === null ? null : found("entry", anchor.start, anchor.end),
            recurrence: recurrenceOf(lexicon, folded),
        };
    };
}

export function parseLiveDraft(text: string, context: LiveContext, options?: LiveParseOptions): LiveDraft {
    return createLiveParser(context)(text, options);
}
