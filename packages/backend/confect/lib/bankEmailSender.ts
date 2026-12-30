/** The one place that decides who an email is really from. */

const CLOUDFLARE_SERVER = "mx.cloudflare.net";
const MAX_HEADER_BYTES = 64 * 1024;
const ADDRESS = /^[^\s@<>()[\]\\,;:"]{1,64}@((?:[a-z\d](?:[a-z\d-]*[a-z\d])?\.)+[a-z\d-]{2,})$/u;

/**
 * Domains confirmed on the company's own site or in its mail DNS records. Every one publishes DMARC, without which
 * Cloudflare has nothing to pass. A subdomain counts: DMARC ties it to the same owner.
 */
export const KNOWN_DOMAINS = {
    "100x100banco.com": "100% Banco",
    "bancamiga.com": "Bancamiga",
    "bancaribe.com.ve": "Bancaribe",
    "bancoactivo.com": "Banco Activo",
    "bancoexterior.com": "Banco Exterior",
    "bancomercantil.com": "Mercantil",
    "bancoplaza.com": "Banco Plaza",
    "bancrecer.com.ve": "Bancrecer",
    "banesco.com": "Banesco",
    "bangente.com.ve": "Bangente",
    "banplus.com": "Banplus",
    "banvenez.com": "Banco de Venezuela",
    "bdt.com.ve": "Banco Digital de los Trabajadores",
    "belo.app": "belo",
    "bfc.com.ve": "BFC",
    "bnc.com.ve": "BNC",
    "bncenlinea.net": "BNC",
    "bt.com.ve": "Banco del Tesoro",
    "delsur.com.ve": "DELSUR",
    "mercantilbanco.com": "Mercantil",
    "mibanco.com.ve": "R4",
    "payoneer.com": "Payoneer",
    "provincial.com": "BBVA Provincial",
    "sofitasa.com": "Sofitasa",
    "venezolano.com": "Venezolano de Crédito",
} satisfies Record<string, string>;

const KNOWN = new Map<string, string>(Object.entries(KNOWN_DOMAINS));

export const domainOf = (address: string) => address.slice(address.lastIndexOf("@") + 1);

export function knownBank(address: string): string | null {
    const labels = domainOf(address).split(".");
    for (let from = 0; from < labels.length - 1; from += 1) {
        const name = KNOWN.get(labels.slice(from).join("."));
        if (name !== undefined) {
            return name;
        }
    }
    return null;
}

/** Drops comments and quoted strings, which can carry text the sender chose. Null when they do not close. */
function structureOf(value: string): string | null {
    let depth = 0;
    let quoted = false;
    let structure = "";
    for (let index = 0; index < value.length; index += 1) {
        const char = value[index];
        if (char === "\\" && (quoted || depth > 0)) {
            index += 1;
        } else if (char === '"' && depth === 0) {
            quoted = !quoted;
        } else if (!quoted && char === "(") {
            depth += 1;
        } else if (!quoted && char === ")") {
            depth -= 1;
            if (depth < 0) {
                return null;
            }
        } else if (!quoted && depth === 0) {
            structure += char;
        }
    }
    return quoted || depth > 0 ? null : structure;
}

/** The address in a `From` value, or null unless it names exactly one. */
export function addressOf(value: string): string | null {
    const structure = structureOf(value);
    if (structure === null) {
        return null;
    }
    const bracketed = /^([^<>]*)<([^<>]*)>\s*$/u.exec(structure);
    if (bracketed?.[1]?.includes("@")) {
        return null;
    }
    const address = (bracketed?.[2] ?? structure).trim().toLowerCase();
    return ADDRESS.test(address) ? address : null;
}

/** The header fields in message order, unfolded, and where the body starts. */
export function splitMessage(raw: Uint8Array) {
    const text = new TextDecoder("latin1").decode(raw.subarray(0, MAX_HEADER_BYTES));
    const end = /\r?\n\r?\n/u.exec(text);
    if (end === null) {
        return { bodyStart: 0, fields: [] };
    }
    const fields = text
        .slice(0, end.index)
        .split(/\r?\n(?![\t ])/u)
        .map((line) => {
            const colon = line.indexOf(":");
            return {
                name: line.slice(0, Math.max(colon, 0)).trim().toLowerCase(),
                value: line
                    .slice(colon + 1)
                    .replaceAll(/\r?\n/gu, "")
                    .trim(),
            };
        });
    return { bodyStart: end.index + end[0].length, fields };
}

type Fields = ReturnType<typeof splitMessage>["fields"];

function dmarcPasses(results: string, fromDomain: string) {
    const [server = "", ...methods] = structureOf(results)?.split(";") ?? [];
    if (server.trim().split(/\s/u)[0]?.toLowerCase() !== CLOUDFLARE_SERVER) {
        return false;
    }
    // Cloudflare reports DMARC once, so a second result was smuggled in through a value it copied from the sender.
    const [dmarc, second] = methods.filter((method) => /^\s*dmarc\s*=/iu.test(method));
    if (dmarc === undefined || second !== undefined || !/^\s*dmarc\s*=\s*pass(?:\s|$)/iu.test(dmarc)) {
        return false;
    }
    const checked = /\sheader\.from\s*=\s*(\S+)/iu.exec(dmarc)?.[1]?.toLowerCase();
    return checked !== undefined && (checked === fromDomain || fromDomain.endsWith(`.${checked}`));
}

/**
 * Cloudflare writes one `Received`, then its result, then its spam score, all above whatever the sender wrote. A result
 * below any of that is the sender's own, even when Cloudflare left none. DMARC is the result tied to the `From` address
 * people see.
 */
function cloudflareResults(fields: Fields) {
    const at = fields.findIndex(({ name }) => name === "authentication-results");
    const above = fields.slice(0, Math.max(at, 0)).map(({ name }) => name);
    const own = above.filter((name) => name === "received").length <= 1 && !above.includes("x-cf-spamh-score");
    return own ? fields[at]?.value : undefined;
}

export function checkSender(fields: Fields) {
    const [from, second] = fields.filter(({ name }) => name === "from");
    const sender = from === undefined || second !== undefined ? null : addressOf(from.value);
    const results = cloudflareResults(fields);
    return {
        sender,
        verified: sender !== null && results !== undefined && dmarcPasses(results, domainOf(sender)),
    };
}
