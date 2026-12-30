import { execFile } from "node:child_process";
import { promisify } from "node:util";

import { knowledgeKey, knowledgeKeys, merchantKey } from "@outlayr/money/merchant-key";
import * as Schema from "effect/Schema";

// Looks up well-known shops before anyone types them. See docs/operations/merchant-logos.md.
const BRANDS_URL = "https://cdn.jsdelivr.net/npm/name-suggestion-index@9.0.20261121/dist/json/nsi.min.json";
// Every lookup makes at most 4 searches, so 15 a minute stays under the Hobby plan's 100 with room for people's own.
const START_EVERY_MS = 4000;
// Machines and street furniture carry a brand that is already listed under its shop.
const NOT_A_SHOP = /^brands\/(?:advertising|amenity\/(?:atm|vending_machine|post_box|telephone|parcel_locker))/u;

const COUNTRIES = {
    ar: { currencies: ["ARS"], locale: "es-AR" },
    co: { currencies: ["COP"], locale: "es-CO" },
    mx: { currencies: ["MXN"], locale: "es-MX" },
    // Venezuelans log the same shop in both.
    ve: { currencies: ["VES", "USD"], locale: "es-VE" },
} as const;
type Country = keyof typeof COUNTRIES;
const COUNTRY_CODES = Object.keys(COUNTRIES) as Country[];

// The index knows about forty Venezuelan brands.
const VENEZUELA = `
Farmatodo, Locatel, Farmahorro, Farmacias SAAS, Farmabien, Farmarket, Farmadon, Central Madeirense, Excelsior Gama, Automercados Plaza's,
Unicasa, Luvebras, Páramo, Forum Supermayorista, Makro, Río Supermarket, Sigo, Supermercados Líder, San Diego Automercado, El Patio,
Mercal, PDVAL, Bicentenario, Hiper Líder, Kromi Market, Garzón Hipermercado, Latino Supermercados, De Cándido, Enne, Centro 99,
Tiendas Daka, Damasco, Multimax, Traki, El Castillo, Beco, Balú, Epa, Ferretotal, Novex, Ferka, Ivoo, Frigilux, Cyberlux, Samsung Venezuela,
Digitel, Movilnet, Movistar, Inter, SimpleTV, NetUno, CANTV, Fibex Telecom, Airtek, Vnet, Thundernet, Corpoelec, Hidrocapital, Gas Comunal,
Cinex, Cines Unidos, Arturo's, Churromanía, Wendy's, McDonald's, Burger King, Subway, Pizza Hut, Papa John's, Domino's Pizza, KFC,
Avila Burger, Tostadas Café, Café Venezuela, St. Honoré, Danubio, Pastelería Mozart, Chipi's Burger, El Budare, Doña Arepa, Miga's,
Tequechongos, Franca, Rey David, Full Pizza, Gelato, Yogen Früz, 4D Gelateria, Heladería Efe, Tío Rico, Plumrose,
Yummy, Ridery, PedidosYa, Yango, Cashea, Krece, Rapikom, Zoom, MRW, Tealca, Domesa, DHL, Liberty Express, Aerocav,
Conviasa, Laser Airlines, Avior, Rutaca, Estelar, Venezolana, Aeropostal, Turpial Airlines, Smart Fit, Gold's Gym, Zona Fit, Planet Fitness,
Banesco, Mercantil, Provincial, Banco de Venezuela, BNC, Bancamiga, Bancaribe, Banplus, Banco Exterior, Banco Plaza, Banco Activo, Venezolano de Crédito,
Zara, Bershka, Pull and Bear, Stradivarius, Mango, Adidas, Nike, Puma, Aishti, Tijerazo, Graffiti, Ovejita, Studio F, Aldo, Totto, Miniso,
Tecniciencia Libros, Librería Nacho, Sambil, Tolón, Parque Cerro Verde, El Recreo, Líder, Millennium Mall, Hospital de Clínicas Caracas,
Clínica El Ávila, Mercantil Seguros, Seguros Caracas, La Previsora, Banesco Seguros, Mapfre, Oceánica de Seguros, Farmacia Meditotal, Vepagos, Toyota, Chery
`;

// The search finds another business's site for these, so their entries were corrected by hand.
const CORRECTED = new Set([
    "aeropostal|usd",
    "aeropostal|ves",
    "cruz verde|cop",
    "flexi|mxn",
    "venezolana|usd",
    "venezolana|ves",
    "zapaterias 3 hermanos|mxn",
]);

const Index = Schema.Struct({
    nsi: Schema.Record(
        Schema.String,
        Schema.Struct({
            items: Schema.optional(
                Schema.Array(
                    Schema.Struct({
                        displayName: Schema.String,
                        locationSet: Schema.Struct({ include: Schema.optional(Schema.Array(Schema.Unknown)) }),
                    })
                )
            ),
        })
    ),
});
const decodeIndex = Schema.decodeUnknownSync(Index);
const decodeCredits = Schema.decodeUnknownSync(
    Schema.Struct({ data: Schema.Struct({ remainingCredits: Schema.Number }) })
);
const decodeRows = Schema.decodeUnknownSync(Schema.Array(Schema.NullOr(Schema.Struct({ source: Schema.String }))));

const required = (name: string) => {
    const value = process.env[name];
    if (!value) {
        throw new Error(`${name} is not set`);
    }
    return value;
};
const option = (name: string, fallback: number) => {
    const at = process.argv.indexOf(`--${name}`);
    const value = at === -1 ? fallback : Number(process.argv[at + 1]);
    if (!Number.isInteger(value)) {
        throw new TypeError(`--${name} needs a whole number`);
    }
    return value;
};
const sleep = (ms: number) =>
    new Promise((resolve) => {
        setTimeout(resolve, ms);
    });

const run = promisify(execFile);
// The CLI prefers these over the self-hosted variables and also reads them from env files, unless set but empty.
const OTHER_TARGETS = { CONVEX_DEPLOYMENT: "", CONVEX_DEPLOYMENT_TOKEN: "", CONVEX_DEPLOY_KEY: "" };
const CONVEX_ENV = { ...process.env, ...OTHER_TARGETS };
const convex = async (name: string, args: unknown): Promise<unknown> => {
    const { stdout } = await run("node_modules/.bin/convex", ["run", name, JSON.stringify(args)], { env: CONVEX_ENV });
    return stdout.trim() === "" ? null : JSON.parse(stdout);
};

const creditsLeft = async (key: string) => {
    const response = await fetch("https://api.firecrawl.dev/v2/team/credit-usage", {
        headers: { Authorization: `Bearer ${key}` },
    });
    return decodeCredits(await response.json()).data.remainingCredits;
};

const brandsOf = async (): Promise<Record<Country, string[]>> => {
    const { nsi } = decodeIndex(await (await fetch(BRANDS_URL)).json());
    const items = Object.entries(nsi).flatMap(([path, { items: found = [] }]) =>
        path.startsWith("brands/") && !NOT_A_SHOP.test(path) ? found : []
    );
    const listed = (country: Country) =>
        items
            .filter(({ locationSet }) => locationSet.include?.includes(country))
            // The index marks a country in brackets, which nobody types.
            .map(({ displayName }) => displayName.replace(/ \(.*\)$/u, ""));
    const extra = VENEZUELA.split(",").map((name) => name.trim());
    return { ar: listed("ar"), co: listed("co"), mx: listed("mx"), ve: [...listed("ve"), ...extra] };
};

const brands = await brandsOf();
const wanted = new Map(
    COUNTRY_CODES.flatMap((country) =>
        COUNTRIES[country].currencies.flatMap((currency) =>
            brands[country]
                .filter((name) => merchantKey(name).length > 1 && !CORRECTED.has(knowledgeKey(name, currency)))
                .map((name) => {
                    const key = knowledgeKey(name, currency);
                    return [key, { country, currency, key, name }] as const;
                })
        )
    )
);
const count = COUNTRY_CODES.map((c) => `${c} ${[...wanted.values()].filter(({ country }) => country === c).length}`);
console.log(`${wanted.size} lookups: ${count.join(", ")}`);
if (!process.argv.includes("--write")) {
    console.log("Dry run. Add --write to search and save them.");
    process.exit(0);
}

const firecrawlKey = required("FIRECRAWL_API_KEY");
// Without both, the Convex CLI would quietly write to whichever deployment this checkout is linked to.
required("CONVEX_SELF_HOSTED_ADMIN_KEY");
console.log(`Writing to ${required("CONVEX_SELF_HOSTED_URL")}`);
/** What people's own lookups need until the plan renews. */
const reserve = option("reserve", 10_000);
const limit = option("limit", wanted.size);

// Linux caps one command-line argument at 128 KB.
const KNOWN_BATCH = 200;
const CREDIT_CHECK_EVERY = 25;
/** Four searches at 2 credits each. */
const MAX_CREDITS_PER_SHOP = 8;
const savedSources = async (shops: readonly { currency: string; name: string }[]): Promise<(string | null)[]> => {
    if (shops.length === 0) {
        return [];
    }
    const keyLists = shops.slice(0, KNOWN_BATCH).map(({ currency, name }) => knowledgeKeys(name, currency));
    const rows = decodeRows(await convex("merchantKnowledge:lookupMany", { keyLists, now: Date.now() }));
    return [...rows.map((row) => row?.source ?? null), ...(await savedSources(shops.slice(KNOWN_BATCH)))];
};

const all = [...wanted.values()];
const sources = await savedSources(all);
// A model's guess is worth replacing. A site someone sent in themselves is not.
const missing = all.filter((_, index) => sources[index] === null || sources[index] === "model").slice(0, limit);
console.log(
    `${sources.filter((source) => source === "web" || source === "user").length} already saved, ${missing.length} to look up`
);

const started: Promise<unknown>[] = [];
for (const [index, { country, currency, key, name }] of missing.entries()) {
    if (index % CREDIT_CHECK_EVERY === 0) {
        // Lookups still running have not spent all their credits yet.
        await Promise.all(started);
        const left = await creditsLeft(firecrawlKey);
        if (left - CREDIT_CHECK_EVERY * MAX_CREDITS_PER_SHOP < reserve) {
            console.log(`Stopped at ${index}: ${left} credits left, too close to the reserve of ${reserve}`);
            break;
        }
        console.log(`${index}/${missing.length}, ${left} credits left`);
    }
    started.push(
        convex("groundedLookup:run", {
            currency,
            income: false,
            key,
            locale: COUNTRIES[country].locale,
            name,
            regionCode: country.toUpperCase(),
        }).catch((error: unknown) => console.warn(name, error instanceof Error ? error.message.slice(0, 200) : error))
    );
    await sleep(START_EVERY_MS);
}
await Promise.all(started);
const saved = await savedSources(missing.slice(0, started.length));
console.log(`Saved ${saved.filter((source) => source === "web").length} of ${started.length}`);
