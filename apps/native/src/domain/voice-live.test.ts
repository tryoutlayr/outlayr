import { RECURRING_TYPE } from "@outlayr/money/recurrence";
import { namedZone, zonedCalendar } from "@outlayr/money/zoned-calendar";
import { describe, expect, it } from "vite-plus/test";

import type { Language } from "@/i18n/languages";

import { parseLiveDraft } from "./voice-live";
import type { LiveDraft, LiveParseOptions } from "./voice-live";

// A Wednesday.
const NOW = new Date(2026, 10, 11, 9, 30);

const ACCOUNTS = [
    { currency: "VES", id: "banesco", name: "Banesco" },
    { currency: "USD", id: "banesco-usd", name: "Banesco USD" },
    { currency: "VES", id: "bancamiga", name: "Bancamiga" },
    { currency: "USD", id: "zelle", name: "Zelle" },
    { currency: "VES", id: "debito", name: "Débito Móvil" },
    { currency: "JPY", id: "rakuten", name: "楽天" },
    { currency: "JPY", id: "mitsui", name: "三井住友" },
    { currency: "KRW", id: "shinhan", name: "신한" },
    { currency: "KRW", id: "kb", name: "국민" },
];

const CATEGORIES = [
    { id: "groceries", income: false, name: "Groceries" },
    { id: "mercado", income: false, name: "Mercado" },
    { id: "cafe", income: false, name: "Café" },
    { id: "cafe-ja", income: false, name: "カフェ" },
    { id: "sikbi", income: false, name: "식비" },
    { id: "salary", income: true, name: "Salary" },
    { id: "freelance", income: true, name: "Freelance" },
];

function parse(text: string, language: Language = "en", options?: LiveParseOptions) {
    return parseLiveDraft(
        text,
        { accounts: ACCOUNTS, categories: CATEGORIES, currency: "USD", language, now: NOW },
        options
    );
}

const spanOf = (text: string, field: { end: number; start: number } | null) =>
    field === null ? null : text.slice(field.start, field.end);

describe("amount", () => {
    it.each([
        ["en", "I paid $1,500.50 for lunch", 1500.5],
        ["en", "I paid 1,500 dollars for lunch", 1500],
        ["en", "I paid 15.99 dollars for lunch", 15.99],
        ["en", "I paid 1.5 dollars for lunch", 1.5],
        ["en", "I paid $20k for rent", 20_000],
        ["es", "Gasté 1.500,50 dólares en comida", 1500.5],
        ["es", "Gasté 1,500.50 dólares en comida", 1500.5],
        ["es", "Gasté 1.500 dólares en comida", 1500],
        ["es", "Gasté 15,99 dólares en comida", 15.99],
        ["es", "Gasté 20 mil bolívares en comida", 20_000],
        ["es-ES", "Gasté 2.500.000 euros en comida", 2_500_000],
        ["pt", "Paguei R$ 1.234,56 no mercado", 1234.56],
        ["pt", "Paguei 3,5 milhões de reais", 3_500_000],
        ["fr", "J'ai payé 1 500,50 euros pour le café", 1500.5],
        ["fr", "J'ai payé 1 500,50 euros pour le café", 1500.5],
        ["fr", "J'ai payé 15,99 euros pour le café", 15.99],
        ["de", "Ich habe 1.500,50 Euro für Kaffee bezahlt", 1500.5],
        ["de", "Ich habe 15,99 Euro für Kaffee bezahlt", 15.99],
        ["de", "Ich habe 1.500 Euro für Miete bezahlt", 1500],
        ["de", "Ich habe 3 Tausend Euro für Miete bezahlt", 3000],
        ["de", "50 Euro bei REWE am 5. Mai", 50],
        ["de", "Ich habe am 5. Mai 50 Euro bezahlt", 50],
        ["de", "Ich habe am 5,50 Euro bezahlt", 5.5],
    ] as const)("%s: %s", (language, text, expected) => {
        expect(parse(text, language, { final: true }).amount?.value).toBe(expected);
    });

    it("rounds to the spoken currency's minor units, not the default's", () => {
        expect(parse("paid 1,000.456 dollars", "en").amount?.value).toBe(1000.46);
    });

    it("ignores clock times, dates, years and percentages", () => {
        expect(parse("at 5:30 pm I paid 12 dollars", "en").amount?.value).toBe(12);
        expect(parse("el 15 de marzo gasté 20 dólares", "es").amount?.value).toBe(20);
        expect(parse("on March 5 I paid 8 dollars", "en").amount?.value).toBe(8);
        expect(parse("en marzo de 2026 gasté 30 dólares", "es").amount?.value).toBe(30);
        expect(parse("a las 5 gasté 9 euros", "es").amount?.value).toBe(9);
        expect(parse("on 12/11/2026 I paid 20 for lunch", "en").amount?.value).toBe(20);
        expect(parse("I paid 20% tip", "en", { final: true }).amount).toBeNull();
        expect(parse("every 2 weeks I pay 15 dollars", "en").amount?.value).toBe(15);
    });

    it("prefers a number with a currency over a quantity", () => {
        const text = "3 coffees for 12 dollars";
        const draft = parse(text);
        expect(draft.amount?.value).toBe(12);
        expect(spanOf(text, draft.amount)).toBe("12");
        expect(spanOf(text, draft.currency)).toBe("dollars");
        expect(draft.currency?.value).toBe("USD");
    });

    it("reads symbols and codes before and after the number", () => {
        expect(parse("paid €20").currency?.value).toBe("EUR");
        expect(parse("pagué 20 bs").currency?.value).toBe("VES");
        expect(parse("paid usd 20").currency?.value).toBe("USD");
        expect(parse("paid R$ 20").currency?.value).toBe("BRL");
        expect(parse("paid 20").currency).toBeNull();
    });

    it("reads stablecoin codes and the tether word", () => {
        expect(parse("paid usdt 20").currency?.value).toBe("USDT");
        expect(parse("paid 20 usdc").currency?.value).toBe("USDC");
        expect(parse("paid 20 tether").currency?.value).toBe("USDT");
    });

    it("holds a bare trailing number until the next word or the final transcript", () => {
        expect(parse("I paid 20").amount).toBeNull();
        expect(parse("I paid 15.").amount).toBeNull();
        expect(parse("I paid 20", "en", { final: true }).amount?.value).toBe(20);
        expect(parse("I paid 15.", "en", { final: true }).amount?.value).toBe(15);
        expect(parse("Gasté 20", "es").amount).toBeNull();
        expect(parse("Gasté 20 mil", "es").amount?.value).toBe(20_000);
    });
});

describe("accounts and categories", () => {
    it("prefers the longest account name", () => {
        const text = "I paid with Banesco USD for lunch";
        const draft = parse(text);
        expect(draft.accountId?.value).toBe("banesco-usd");
        expect(spanOf(text, draft.accountId)).toBe("Banesco USD");
        expect(parse("I paid with Banesco for lunch").accountId?.value).toBe("banesco");
    });

    it("hears Bancamiga however the transcriber split or doubled the letters", () => {
        const doubled = "Gasté 125.623,04 bolívares en el Automercados Plaza con el BancaAmiga.";
        expect(parse(doubled, "es", { final: true }).accountId?.value).toBe("bancamiga");
        const spaced = "Gasté 20 dólares con Banca Amiga";
        const draft = parse(spaced, "es", { final: true });
        expect(draft.accountId?.value).toBe("bancamiga");
        expect(spanOf(spaced, draft.accountId)).toBe("Banca Amiga");
    });

    it("matches a name the account itself spells with a space", () => {
        const text = "Gasté 20 dólares con Bancamiga";
        const draft = parseLiveDraft(
            text,
            {
                accounts: [{ currency: "VES", id: "banca-amiga", name: "Banca Amiga" }],
                categories: [],
                currency: "USD",
                language: "es",
                now: NOW,
            },
            { final: true }
        );
        expect(draft.accountId?.value).toBe("banca-amiga");
        expect(spanOf(text, draft.accountId)).toBe("Bancamiga");
    });

    it("does not find a short name inside a longer word", () => {
        const draft = parseLiveDraft(
            "Gasté 20 dólares en la bodega",
            {
                accounts: [{ currency: "VES", id: "bod", name: "BOD" }],
                categories: [],
                currency: "USD",
                language: "es",
                now: NOW,
            },
            { final: true }
        );
        expect(draft.accountId).toBeNull();
    });

    it("hears Banesco in a Spanish transcript that spelled it with a v", () => {
        const text = "Veinte dólares en Farmatodo con Vanesco hoy";
        const draft = parse(text, "es");
        expect(draft.accountId?.value).toBe("banesco");
        expect(spanOf(text, draft.accountId)).toBe("Vanesco");
        expect(parse("I paid with Vanesco for lunch").accountId).toBeNull();
    });

    it("waits at the tail while a longer name could still be coming", () => {
        expect(parse("I paid with Banesco").accountId).toBeNull();
        expect(parse("I paid with Banesco", "en", { final: true }).accountId?.value).toBe("banesco");
        expect(parse("I paid with Zelle").accountId?.value).toBe("zelle");
    });

    it("matches ignoring case and accents, on whole words only", () => {
        const text = "pagué con DEBITO MOVIL y café";
        const draft = parse(text, "es");
        expect(draft.accountId?.value).toBe("debito");
        expect(spanOf(text, draft.accountId)).toBe("DEBITO MOVIL");
        expect(draft.categoryId?.value).toBe("cafe");
        expect(spanOf(text, draft.categoryId)).toBe("café");
        expect(parse("paid with Zellers for lunch").accountId).toBeNull();
    });

    it("maps a mention back to its own span when an emoji comes before it", () => {
        const text = "Gasté 20 dólares en 🍔 Groceries";
        const draft = parse(text, "es", { final: true });
        expect(draft.categoryId?.value).toBe("groceries");
        expect(spanOf(text, draft.categoryId)).toBe("Groceries");
    });

    it("finds a name written with an astral letter", () => {
        const text = "Gasté 20 dólares en 𠮷野家";
        const draft = parseLiveDraft(
            text,
            {
                accounts: [],
                categories: [{ id: "yoshinoya", income: false, name: "𠮷野家" }],
                currency: "USD",
                language: "es",
                now: NOW,
            },
            { final: true }
        );
        expect(draft.categoryId?.value).toBe("yoshinoya");
        expect(spanOf(text, draft.categoryId)).toBe("𠮷野家");
    });

    it("matches a category only as written, keeping loose spelling for accounts", () => {
        const context = {
            accounts: [],
            categories: [{ id: "cafe", income: false, name: "Cafe" }],
            currency: "USD",
            language: "es" as const,
            now: NOW,
        };
        expect(parseLiveDraft("Gasté 5 dólares en Caffe", context, { final: true }).categoryId).toBeNull();
        expect(parseLiveDraft("Gasté 5 dólares en Cafe", context, { final: true }).categoryId?.value).toBe("cafe");
    });

    it("matches an income category only for income", () => {
        expect(parse("got paid 500 dollars salary", "en").categoryId?.value).toBe("salary");
        expect(parse("I spent 5 dollars on freelance", "en").categoryId).toBeNull();
        expect(parse("got paid 5 dollars freelance", "en").categoryId?.value).toBe("freelance");
        expect(parse("got paid 5 dollars for groceries", "en").categoryId).toBeNull();
    });

    it("leaves the account empty when the text names two different ones", () => {
        expect(parse("paid with Zelle and Débito Móvil for lunch").accountId).toBeNull();
    });
});

describe("transfers", () => {
    it.each([
        ["en", "I moved 200 dollars from Banesco to Zelle", "Banesco", "Zelle"],
        ["en", "I transferred 200 dollars to my Zelle account from Banesco USD", "Banesco USD", "Zelle"],
        ["es", "Transferí 200 dólares de Banesco a Zelle", "Banesco", "Zelle"],
        ["es", "Pasé 200 dólares de la cuenta Banesco USD a mi Zelle", "Banesco USD", "Zelle"],
        ["pt", "Transferi 200 dólares da Banesco para a Zelle", "Banesco", "Zelle"],
        ["fr", "J'ai transféré 200 euros de Banesco à Zelle", "Banesco", "Zelle"],
        ["fr", "J'ai viré 200 euros de mon compte Zelle vers Banesco USD", "Zelle", "Banesco USD"],
        ["de", "Ich habe 200 Euro von Banesco auf Zelle überwiesen", "Banesco", "Zelle"],
        ["de", "Ich habe 200 Euro von meinem Konto Zelle auf Banesco USD verschoben", "Zelle", "Banesco USD"],
    ] as const)("%s: %s", (language, text, from, to) => {
        const draft = parse(text, language, { final: true });
        expect(draft.kind?.value).toBe("transfer");
        expect(spanOf(text, draft.fromAccountId)).toBe(from);
        expect(spanOf(text, draft.toAccountId)).toBe(to);
        expect(draft.accountId).toBeNull();
        expect(draft.categoryId).toBeNull();
        expect(draft.recurrence).toBeNull();
    });

    it("reads two accounts without prepositions as from then to", () => {
        const draft = parse("moved 50 Zelle Débito Móvil", "en", { final: true });
        expect(draft.fromAccountId?.value).toBe("zelle");
        expect(draft.toAccountId?.value).toBe("debito");
    });

    it("treats sent and pasé as a transfer only once an account says so", () => {
        expect(parse("sent $20 to Zelle", "en").kind).toBeNull();
        expect(parse("sent $20 to Zelle", "en").accountId).toBeNull();
        expect(parse("sent $20 from Zelle to Débito Móvil", "en").kind?.value).toBe("transfer");
        expect(parse("pasé 20 dólares por el super", "es").kind).toBeNull();
    });

    it("moves the source account's currency when none is spoken", () => {
        expect(parse("moved 200 from Banesco to Débito Móvil for rent", "en").currency?.value).toBe("VES");
        expect(parse("moved 200 euros from Banesco to Débito Móvil", "en").currency?.value).toBe("EUR");
    });

    it("does not use one account on both sides", () => {
        const draft = parse("moved 50 from Zelle to Zelle", "en");
        expect(draft.fromAccountId?.value).toBe("zelle");
        expect(draft.toAccountId).toBeNull();
    });
});

describe("income", () => {
    it.each([
        ["en", "I got paid 500 dollars", true],
        ["en", "someone paid me 40 dollars", true],
        ["en", "I paid 40 dollars for lunch", false],
        ["es", "Me pagaron 500 dólares", true],
        ["es", "Recibí 500 dólares", true],
        ["es", "Gasté 40 dólares", false],
        ["pt", "Recebi 500 dólares", true],
        ["pt", "Paguei 40 dólares", false],
        ["fr", "J'ai reçu 500 euros", true],
        ["fr", "On m'a payé 500 euros", true],
        ["fr", "J'ai payé 40 euros", false],
        ["de", "Ich habe 500 Euro bekommen", true],
        ["de", "Mir wurden 500 Euro überwiesen", true],
        ["de", "Mein Gehalt von 2.500 Euro", true],
        ["de", "Ich habe 40 Euro bezahlt", false],
    ] as const)("%s: %s", (language, text, expected) => {
        expect(parse(text, language, { final: true }).income?.value).toBe(expected);
    });

    it("does not call a trailing 'paid' an expense before 'me' can follow", () => {
        expect(parse("someone paid").income).toBeNull();
        expect(parse("someone paid me").income?.value).toBe(true);
    });
});

describe("dates", () => {
    const day = (draft: LiveDraft) => draft.date?.value.getDate();

    it("resolves relative days in every language", () => {
        expect(parse("paid 5 dollars yesterday").date?.value.getDate()).toBe(10);
        expect(parse("paid 5 dollars the day before yesterday").date?.value.getDate()).toBe(9);
        expect(parse("pagué ayer", "es").date?.value.getDate()).toBe(10);
        expect(parse("pagué anteayer", "es").date?.value.getDate()).toBe(9);
        expect(parse("paguei ontem", "pt").date?.value.getDate()).toBe(10);
        expect(parse("j'ai payé avant-hier", "fr").date?.value.getDate()).toBe(9);
        expect(parse("ich habe gestern bezahlt", "de").date?.value.getDate()).toBe(10);
        expect(parse("ich habe vorgestern bezahlt", "de").date?.value.getDate()).toBe(9);
    });

    it("keeps the clock for today and noon for other days", () => {
        expect(parse("paid today").date?.value).toBe(NOW);
        const yesterday = parse("paid yesterday").date?.value;
        expect(yesterday?.getHours()).toBe(12);
        expect(yesterday?.getMonth()).toBe(10);
    });

    it("picks the latest past weekday, a week back when it is today", () => {
        expect(day(parse("paid on monday ok", "en"))).toBe(9);
        expect(day(parse("paid on wednesday ok", "en"))).toBe(4);
        expect(day(parse("pagué el sábado ok", "es"))).toBe(7);
        expect(day(parse("paguei na terça-feira ok", "pt"))).toBe(10);
        expect(day(parse("j'ai payé vendredi dernier", "fr"))).toBe(6);
        expect(day(parse("ich habe am Freitag bezahlt ok", "de"))).toBe(6);
    });

    it("counts weekdays back from the ledger's today, not the device's", () => {
        const caracas = namedZone("America/Caracas");
        expect.assert(caracas);
        // Monday 00:30 UTC: still Sunday evening in Caracas, so "sunday" means a week back.
        const now = new Date(Date.UTC(2026, 10, 16, 0, 30));
        const draft = parseLiveDraft(
            "paid on sunday ok",
            { accounts: ACCOUNTS, categories: CATEGORIES, currency: "USD", language: "en", now, zone: caracas },
            undefined
        );
        expect.assert(draft.date);
        expect(zonedCalendar(caracas).dayKey(draft.date.value.getTime())).toBe("2026-11-08");
    });

    it("skips an upcoming weekday and waits on a weekday at the tail", () => {
        expect(parse("paid next friday ok", "en").date).toBeNull();
        expect(parse("pagué el lunes que viene", "es").date).toBeNull();
        expect(parse("ich habe nächsten Freitag bezahlt", "de").date).toBeNull();
        expect(parse("pagué el lunes", "es").date).toBeNull();
        expect(parse("pagué el lunes", "es", { final: true }).date?.value.getDate()).toBe(9);
    });

    it("crosses month boundaries", () => {
        const first = new Date(2026, 10, 1, 8, 0);
        const draft = parseLiveDraft(
            "ayer",
            { accounts: [], categories: [], currency: "USD", language: "es", now: first },
            { final: true }
        );
        expect(draft.date?.value.getMonth()).toBe(9);
        expect(draft.date?.value.getDate()).toBe(31);
    });
});

describe("recurrence", () => {
    it.each([
        ["en", "Netflix 15 dollars every month", 1, RECURRING_TYPE.monthly],
        ["en", "gym 15 dollars a month", 1, RECURRING_TYPE.monthly],
        ["en", "15 dollars every 2 weeks", 2, RECURRING_TYPE.weekly],
        ["en", "15 dollars every other month", 2, RECURRING_TYPE.monthly],
        ["en", "15 dollars annually", 1, RECURRING_TYPE.yearly],
        ["es", "Netflix 15 dólares cada mes", 1, RECURRING_TYPE.monthly],
        ["es", "Netflix 15 dólares al mes", 1, RECURRING_TYPE.monthly],
        ["es", "15 dólares todos los años", 1, RECURRING_TYPE.yearly],
        ["es", "15 dólares cada 15 días", 15, RECURRING_TYPE.daily],
        ["es-ES", "15 euros mensual", 1, RECURRING_TYPE.monthly],
        ["pt", "15 reais todo mês", 1, RECURRING_TYPE.monthly],
        ["pt", "15 reais a cada 3 meses", 3, RECURRING_TYPE.monthly],
        ["pt-PT", "15 euros por semana", 1, RECURRING_TYPE.weekly],
        ["fr", "15 euros chaque mois", 1, RECURRING_TYPE.monthly],
        ["fr", "15 euros toutes les 2 semaines", 2, RECURRING_TYPE.weekly],
        ["fr", "15 euros par an", 1, RECURRING_TYPE.yearly],
        ["de", "15 Euro jeden Monat", 1, RECURRING_TYPE.monthly],
        ["de", "15 Euro alle 2 Wochen", 2, RECURRING_TYPE.weekly],
        ["de", "15 Euro jeden zweiten Monat", 2, RECURRING_TYPE.monthly],
        ["de", "15 Euro jedes Jahr", 1, RECURRING_TYPE.yearly],
        ["de", "15 Euro jeden Tag", 1, RECURRING_TYPE.daily],
        ["de", "15 Euro wöchentlich", 1, RECURRING_TYPE.weekly],
        ["de", "15 Euro jährlich", 1, RECURRING_TYPE.yearly],
    ] as const)("%s: %s", (language, text, coefficient, type) => {
        expect(parse(text, language).recurrence?.value).toStrictEqual({ coefficient, type });
    });

    it("does not read a past or one-off span as a subscription", () => {
        expect(parse("paid 15 dollars a month ago").recurrence).toBeNull();
        expect(parse("paid 15 dollars for a month").recurrence).toBeNull();
        expect(parse("el mes pasado pagué 15 dólares", "es").recurrence).toBeNull();
    });

    it("waits for the unit before committing", () => {
        expect(parse("15 dollars every").recurrence).toBeNull();
        expect(parse("15 dollars every 2").recurrence).toBeNull();
    });

    it("gives a transfer none", () => {
        expect(parse("moved 15 dollars from Zelle to Banesco every month").recurrence).toBeNull();
    });
});

describe("while the text grows", () => {
    const SENTENCES = [
        ["en", "I paid 1,500.50 dollars for groceries at Banesco USD yesterday every month"],
        ["en", "I moved 200 dollars from Banesco to Zelle yesterday"],
        ["en", "someone paid me 40 dollars for Salary on monday"],
        ["es", "Gasté 1.500,50 dólares en café con Banesco USD ayer cada mes"],
        ["es", "Pasé 200 dólares de Banesco a Zelle ayer"],
        ["es", "Me pagaron 20 mil bolívares de Salary el lunes"],
        ["es-ES", "Gasté 1.500,50 euros en café con Zelle hoy mensual"],
        ["pt", "Paguei R$ 1.234,56 no mercado com Banesco USD ontem todo mês"],
        ["pt", "Transferi 200 dólares da Banesco para a Zelle ontem"],
        ["fr", "J'ai payé 1 500,50 euros pour le café avec Banesco USD hier chaque mois"],
        ["fr", "J'ai transféré 200 euros de Banesco à Zelle hier"],
        ["de", "Ich habe 1.500,50 Euro für Café mit Banesco USD gestern jeden Monat bezahlt"],
        ["de", "Ich überweise 200 Euro von Banesco auf Zelle gestern"],
        ["de", "Mir wurden 40 Euro Salary am Montag überwiesen"],
    ] as const;

    const FIELDS = [
        "accountId",
        "amount",
        "categoryId",
        "currency",
        "date",
        "fromAccountId",
        "income",
        "kind",
        "recurrence",
        "toAccountId",
    ] as const;

    const valueOf = (draft: LiveDraft, field: (typeof FIELDS)[number]) => JSON.stringify(draft[field]?.value ?? null);

    it.each(SENTENCES)("%s: %s", (language, sentence) => {
        const settled = parse(sentence, language, { final: true });
        const words = sentence.split(" ");
        for (let count = 1; count <= words.length; count += 1) {
            const draft = parse(words.slice(0, count).join(" "), language);
            for (const field of FIELDS) {
                const seen = valueOf(draft, field);
                if (seen !== "null") {
                    expect(seen, `${field} after "${words.slice(0, count).join(" ")}"`).toBe(valueOf(settled, field));
                }
            }
        }
    });
});

describe("spoken language", () => {
    it("reads what was said in another language than the app's", () => {
        const spanish = parse("Pagué 12,50 en el mercado ayer con mi Banesco", "en", { final: true });
        expect(spanish.amount?.value).toBe(12.5);
        expect(spanish.date?.value.getDate()).toBe(10);
        expect(spanish.categoryId?.value).toBe("mercado");
        expect(spanish.accountId?.value).toBe("banesco");

        const english = parse("I paid 1,500 for groceries yesterday", "es", { final: true });
        expect(english.amount?.value).toBe(1500);
        expect(english.date?.value.getDate()).toBe(10);
        expect(english.categoryId?.value).toBe("groceries");
    });

    it("transfers between accounts named in another language than the app's", () => {
        const draft = parse("transferí 20 de Zelle a Banesco USD", "en", { final: true });
        expect(draft.kind?.value).toBe("transfer");
        expect(draft.fromAccountId?.value).toBe("zelle");
        expect(draft.toAccountId?.value).toBe("banesco-usd");
    });

    it("keeps an English sentence in English when it names a Japanese shop", () => {
        const draft = parse("yesterday I spent 20 dollars at 無印", "en", { final: true });
        expect(draft.date?.value.getDate()).toBe(10);
        expect(draft.income?.value).toBe(false);
    });
});

describe("Japanese and Korean", () => {
    const parseCjk = (text: string, options?: LiveParseOptions) => parse(text, "en", options);

    it.each([
        ["コーヒー500円", 500, "JPY"],
        ["スタバで1,200円払った", 1200, "JPY"],
        ["₩5000", 5000, "KRW"],
        ["5000원", 5000, "KRW"],
        ["5만 원", 50_000, "KRW"],
        ["5 万円", 50_000, "JPY"],
        ["5천원", 5000, "KRW"],
        ["오천 원", 5000, "KRW"],
        ["만 원", 10_000, "KRW"],
        ["삼만 오천 원", 35_000, "KRW"],
        ["五百円", 500, "JPY"],
        ["三千五百円", 3500, "JPY"],
        ["一万二千円", 12_000, "JPY"],
        ["5万3千円", 53_000, "JPY"],
        ["1万5000円", 15_000, "JPY"],
        ["2.5万円", 25_000, "JPY"],
        ["5만 3천 5백 원", 53_500, "KRW"],
        ["5 万 3千円", 53_000, "JPY"],
        ["커피 오천원", 5000, "KRW"],
        ["千百円", 1100, "JPY"],
        ["천백원", 1100, "KRW"],
        ["百十一円", 111, "JPY"],
        ["¥五百五十六", 556, "JPY"],
        ["¥五", 5, "JPY"],
        ["어제 인천 5만원 결제", 50_000, "KRW"],
        ["5천원 만두 샀어", 5000, "KRW"],
        ["사원증 재발급에 5000원 썼어", 5000, "KRW"],
        ["¥5万", 50_000, "JPY"],
        ["₩5천", 5000, "KRW"],
        ["¥五百", 500, "JPY"],
    ] as const)("%s is %d %s", (text, value, currency) => {
        const draft = parseCjk(text, { final: true });
        expect(draft.amount?.value).toBe(value);
        expect(draft.currency?.value).toBe(currency);
    });

    it("maps the amount back to the spoken span", () => {
        const text = "コーヒー500円";
        const draft = parseCjk(text, { final: true });
        expect(spanOf(text, draft.amount)).toBe("500");
        expect(spanOf(text, draft.currency)).toBe("円");
    });

    it.each(["一緒に", "十分", "千葉で", "오늘", "3日", "5월", "3시", "5万人", "3일마다", "회사", "사원증", "백화점"])(
        "does not read %s as money",
        (text) => {
            expect(parseCjk(text, { final: true }).amount).toBeNull();
        }
    );

    it("keeps voiced kana apart from their base letter", () => {
        const context = {
            accounts: [{ currency: "JPY", id: "gusto", name: "ガスト" }],
            categories: [],
            currency: "USD",
            language: "en" as const,
            now: NOW,
        };
        expect(parseLiveDraft("ガストで500円", context, { final: true }).accountId?.value).toBe("gusto");
        expect(parseLiveDraft("カストで500円", context, { final: true }).accountId).toBeNull();
        const both = { ...context, accounts: [...context.accounts, { currency: "JPY", id: "kasuto", name: "カスト" }] };
        expect(parseLiveDraft("カ\u3099ストで500円", both, { final: true }).accountId?.value).toBe("gusto");
        const fuel = { ...context, accounts: [], categories: [{ id: "fuel", income: false, name: "ガソリン" }] };
        expect(parseLiveDraft("カ\u3099ソリン500円", fuel, { final: true }).categoryId?.value).toBe("fuel");
    });

    it("finds a category written without spaces", () => {
        const text = "カフェで500円";
        const draft = parseCjk(text, { final: true });
        expect(draft.categoryId?.value).toBe("cafe-ja");
        expect(spanOf(text, draft.categoryId)).toBe("カフェ");
        const korean = parseCjk("식비 만 원", { final: true });
        expect(korean.categoryId?.value).toBe("sikbi");
        expect(korean.amount?.value).toBe(10_000);
    });

    it("finds a name followed straight by its amount", () => {
        expect(parseCjk("カフェ500円", { final: true }).categoryId?.value).toBe("cafe-ja");
        expect(parseCjk("楽天500円", { final: true }).accountId?.value).toBe("rakuten");
        expect(parseCjk("식비5000원", { final: true }).categoryId?.value).toBe("sikbi");
    });

    it("resolves the relative days", () => {
        const day = (text: string) => parseCjk(text, { final: true }).date?.value.getDate();
        expect(day("今日")).toBe(11);
        expect(day("昨日")).toBe(10);
        expect(day("一昨日")).toBe(9);
        expect(day("어제")).toBe(10);
        expect(day("그저께")).toBe(9);
    });

    it("picks the latest past weekday and skips an upcoming one", () => {
        expect(parseCjk("月曜に払った", { final: true }).date?.value.getDate()).toBe(9);
        expect(parseCjk("월요일에 샀어", { final: true }).date?.value.getDate()).toBe(9);
        expect(parseCjk("来週の月曜", { final: true }).date).toBeNull();
        expect(parseCjk("다음 주 월요일", { final: true }).date).toBeNull();
    });

    it("reads the role from the particle after the name", () => {
        const japanese = "楽天から三井住友に5万円移した";
        const ja = parseCjk(japanese, { final: true });
        expect(ja.kind?.value).toBe("transfer");
        expect(spanOf(japanese, ja.fromAccountId)).toBe("楽天");
        expect(spanOf(japanese, ja.toAccountId)).toBe("三井住友");
        expect(ja.amount?.value).toBe(50_000);
        expect(ja.currency?.value).toBe("JPY");

        const korean = "신한에서 국민으로 10만원 이체";
        const ko = parseCjk(korean, { final: true });
        expect(ko.kind?.value).toBe("transfer");
        expect(spanOf(korean, ko.fromAccountId)).toBe("신한");
        expect(spanOf(korean, ko.toAccountId)).toBe("국민");
        expect(ko.amount?.value).toBe(100_000);
        const kakao = parseLiveDraft(
            "카카오에서 신한으로 5만원 이체",
            {
                categories: [],
                currency: "USD",
                language: "en" as const,
                now: NOW,
                accounts: [
                    ...ACCOUNTS,
                    {
                        currency: "KRW",
                        id: "kakao",
                        name: "카카오",
                    },
                ],
            },
            { final: true }
        );
        expect(spanOf("카카오에서 신한으로 5만원 이체", kakao.fromAccountId)).toBe("카카오");
        expect(ko.currency?.value).toBe("KRW");
    });

    it("stops an amount before the word or name that follows it", () => {
        const korean = "신한에서 국민으로 5만 이체했어";
        const ko = parseCjk(korean, { final: true });
        expect(ko.amount?.value).toBe(50_000);
        expect(spanOf(korean, ko.amount)).toBe("5만");
        const ja = parseCjk("楽天から5万三井住友に移した", { final: true });
        expect(ja.amount?.value).toBe(50_000);
        expect(ja.toAccountId?.value).toBe("mitsui");
        expect(parseCjk("신한에서 국민으로 삼만원 이체", { final: true }).amount?.value).toBe(30_000);
        expect(parseCjk("5천 만두 샀어", { final: true }).amount?.value).toBe(5000);
        expect(parseCjk("5만 3일마다", { final: true }).amount?.value).toBe(50_000);
        expect(parseCjk("5万 2週間ごとに", { final: true }).amount?.value).toBe(50_000);
        expect(parseCjk("5만 주유했어", { final: true }).amount?.value).toBe(50_000);
        expect(parseCjk("5만 월요일에 결제", { final: true }).amount?.value).toBe(50_000);
        expect(parseCjk("5만큼", { final: true }).amount?.value).toBe(5);
        const daily = parseCjk("매일 오천원", { final: true });
        expect(daily.amount?.value).toBe(5000);
        expect(daily.recurrence?.value.type).toBe(RECURRING_TYPE.daily);
    });

    it("reads Latin account names in a Japanese sentence by its cue, not its script", () => {
        const draft = parseCjk("Zelleから楽天に5万円移した", { final: true });
        expect(draft.kind?.value).toBe("transfer");
        expect(draft.fromAccountId?.value).toBe("zelle");
        expect(draft.toAccountId?.value).toBe("rakuten");
        const netflix = parse("Netflix 毎月1,200円", "es", { final: true });
        expect(netflix.amount?.value).toBe(1200);
        expect(netflix.recurrence?.value.type).toBe(RECURRING_TYPE.monthly);
        expect(parse("I got paid 20 at 三井住友銀行新宿駅前支店", "en", { final: true }).income?.value).toBe(true);
        const flush = parse("Netflix毎月1,200円", "es", { final: true });
        expect(flush.amount?.value).toBe(1200);
        expect(flush.recurrence?.value.type).toBe(RECURRING_TYPE.monthly);
        expect(parse("Netflix 1,200円", "es", { final: true }).amount?.value).toBe(1200);
    });

    it("does not find a Korean name inside a longer word", () => {
        expect(parseCjk("국민연금 5만 원 냈어", { final: true }).accountId).toBeNull();
        expect(parse("I paid $20 for 국민연금", "en", { final: true }).accountId).toBeNull();
        expect(parseCjk("국민은행에서 5만 원 냈어", { final: true }).accountId?.value).toBe("kb");
    });

    it("ends a Korean name only where its particles end", () => {
        expect(parseCjk("국민의힘 후원금 5만 원 냈어", { final: true }).accountId).toBeNull();
        expect(parseCjk("국민카드로 5만 원 냈어", { final: true }).accountId?.value).toBe("kb");
        expect(parseCjk("국민한테서 5만 원 받았어", { final: true }).accountId?.value).toBe("kb");
    });

    it("prefers a digit amount over a place spelled like a number", () => {
        expect(parseCjk("이천 카페에서 5000 썼어", { final: true }).amount?.value).toBe(5000);
        expect(parseCjk("커피에 오천 썼어 2층 카페에서", { final: true }).amount?.value).toBe(5000);
    });

    it("does not misread a compound count before the repeat unit", () => {
        expect(parseCjk("十二週間ごとに5000円").recurrence).toBeNull();
        expect(parseCjk("열두 달마다 5000원").recurrence).toBeNull();
        expect(parseCjk("百十日ごとに5000円").recurrence).toBeNull();
    });

    it.each(["3 時間後に5000払った", "3 일은 5000 썼어요"])("does not take the duration in %s", (text) => {
        expect(parseCjk(text, { final: true }).amount?.value).toBe(5000);
    });

    it("reads polite transfer verbs and keeps transfer nouns for fees", () => {
        expect(parseCjk("楽天から三井住友に5万円移しました", { final: true }).fromAccountId?.value).toBe("rakuten");
        expect(parseCjk("楽天から三井住友に5万円振り込みました", { final: true }).kind?.value).toBe("transfer");
        expect(parseCjk("移動費に500円使った", { final: true }).kind?.value).not.toBe("transfer");
        expect(parseCjk("이체 수수료로 500원 냈어요", { final: true }).kind?.value).not.toBe("transfer");
        const fee = parseCjk("신한에서 이체 수수료 500원 냈어요", { final: true });
        expect(fee.kind?.value).toBe("entry");
        expect(fee.income?.value).toBe(false);
        expect(parseCjk("楽天から振替手数料に500円払った", { final: true }).kind?.value).toBe("entry");
        expect(parseCjk("楽天から送金手数料を500円払った", { final: true }).kind?.value).toBe("entry");
    });

    it("reads a spaced Korean amount with no currency word", () => {
        const draft = parseCjk("신한에서 국민으로 오천 이체했어", { final: true });
        expect(draft.amount?.value).toBe(5000);
        expect(draft.currency?.value).toBe("KRW");
    });

    it.each(["3 일마다 5000 식비", "3 日ごとに5000使った", "3 시에 5000 썼어요"])(
        "does not take the count in %s",
        (text) => {
            expect(parseCjk(text, { final: true }).amount?.value).toBe(5000);
        }
    );

    it("reads neither 0万 as 10,000 nor 원래 as won", () => {
        expect(parseCjk("0万円", { final: true }).amount).toBeNull();
        expect(parseCjk("5000 원래 가격", { final: true }).currency).toBeNull();
    });

    it("reads a spoken count before the repeat unit", () => {
        expect(parseCjk("二週間ごとに5000円").recurrence?.value).toStrictEqual({
            coefficient: 2,
            type: RECURRING_TYPE.weekly,
        });
        expect(parseCjk("두 달마다 5000원").recurrence?.value).toStrictEqual({
            coefficient: 2,
            type: RECURRING_TYPE.monthly,
        });
    });

    it("reads a cue written flush against the amount", () => {
        expect(parseCjk("신한에서 국민으로 5000이체", { final: true }).kind?.value).toBe("transfer");
        expect(parseCjk("楽天から三井住友に5000移した", { final: true }).kind?.value).toBe("transfer");
        expect(parseCjk("5000받았어", { final: true }).income?.value).toBe(true);
    });

    it("treats a weak transfer cue as a transfer only once a source says so", () => {
        const draft = parseCjk("楽天から5万円送金", { final: true });
        expect(draft.kind?.value).toBe("transfer");
        expect(draft.fromAccountId?.value).toBe("rakuten");
        expect(parseCjk("三井住友に5万円送金", { final: true }).kind).toBeNull();
    });

    it("reads income", () => {
        const japanese = parseCjk("給料30万円", { final: true });
        expect(japanese.income?.value).toBe(true);
        expect(japanese.amount?.value).toBe(300_000);
        expect(japanese.currency?.value).toBe("JPY");
        const korean = parseCjk("월급 300만원 들어왔어", { final: true });
        expect(korean.income?.value).toBe(true);
        expect(korean.amount?.value).toBe(3_000_000);
        expect(korean.currency?.value).toBe("KRW");
    });

    it.each([
        ["毎月980円", 1, RECURRING_TYPE.monthly],
        ["매달 만 원", 1, RECURRING_TYPE.monthly],
        ["2週間ごとに", 2, RECURRING_TYPE.weekly],
    ] as const)("%s recurs %d %s", (text, coefficient, type) => {
        expect(parseCjk(text).recurrence?.value).toStrictEqual({ coefficient, type });
    });

    it("waits for the currency word after a bare run at the tail", () => {
        expect(parseCjk("5万").amount).toBeNull();
        expect(parseCjk("5万", { final: true }).amount?.value).toBe(50_000);
        expect(parseCjk("3일마다 2만").amount).toBeNull();
        // The compound is still being said, so nothing shows until its currency or the next word.
        expect(parseCjk("5만 오").amount).toBeNull();
        expect(parseCjk("5만 오천").amount).toBeNull();
        expect(parseCjk("5만 오천원").amount?.value).toBe(55_000);
    });
});
