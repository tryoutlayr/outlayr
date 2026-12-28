import { domainOf, KNOWN_DOMAINS, knownBank } from "@outlayr/backend/confect/lib/bankEmailSender";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";

/** Synced with the ledger, so a guide started on the phone goes on here. The phone reads and writes the same value. */
export const GUIDE_KEY = "bankEmailGuide";

const Service = Schema.Literals(["gmail", "outlook"]);
export type MailService = typeof Service.Type;

const Guide = Schema.Struct({
    /** When this step was reached. After the last one, only email from then on proves the rule works. */
    at: Schema.Number,
    senders: Schema.Array(Schema.String),
    service: Service,
    /** 0 picks the senders, then the service's own steps, then one more that waits for the first alert. */
    step: Schema.Int,
});
export type Guide = typeof Guide.Type;

export const GUIDE_STEPS = { gmail: 5, outlook: 3 } as const satisfies Record<MailService, number>;

const decodeGuide = Schema.decodeUnknownOption(Schema.fromJsonString(Guide));

export function readGuide(raw: string | null): Guide | null {
    const guide = Option.getOrNull(decodeGuide(raw ?? ""));
    return guide !== null && guide.step >= 0 && guide.step <= GUIDE_STEPS[guide.service] + 1 ? guide : null;
}

export const writeGuide = (guide: Guide | null) => ({ [GUIDE_KEY]: guide === null ? "" : JSON.stringify(guide) });

/** For an address that is gone. Unlike a finished guide, the next address offers one again. */
export const NO_GUIDE = { [GUIDE_KEY]: null };

/** Google's answer moves the guide on, except one from before this step, or Back could never leave step 3. */
export const guideStep = (guide: Guide, answeredAt: number | null) =>
    guide.service === "gmail" && guide.step === 2 && answeredAt !== null && answeredAt >= guide.at ? 3 : guide.step;

export const isWatching = (guide: Guide) => guide.step > GUIDE_STEPS[guide.service];

export interface BankSender {
    domains: readonly string[];
    /** Whether the ledger has an account at this bank. */
    held: boolean;
    name: string;
}

const bankOfDomain = (domain: string) => knownBank(`alerts@${domain}`);

const wordsOf = (name: string) =>
    name
        .normalize("NFD")
        .replaceAll(/\p{M}/gu, "")
        .toLowerCase()
        .match(/[\p{L}\d]+/gu) ?? [];

// People write "Provincial" or "Mercantil", so the words many banks share decide nothing.
const COMMON_WORDS: ReadonlySet<string> = new Set(["banco", "bbva", "de", "del", "los"]);

/** The senders a rule can name, with the banks this ledger has accounts at first. */
export function bankSenders(accountNames: readonly string[]): BankSender[] {
    const accounts = accountNames.map((name) => new Set(wordsOf(name)));
    const holds = (bank: string) => {
        const telling = wordsOf(bank).filter((word) => !COMMON_WORDS.has(word));
        return accounts.some((words) => telling.every((word) => words.has(word)));
    };
    return [...Map.groupBy(Object.entries(KNOWN_DOMAINS), ([, name]) => name)]
        .map(([name, known]) => ({ domains: known.map(([domain]) => domain), held: holds(name), name }))
        .toSorted((one, other) => Number(other.held) - Number(one.held));
}

export const bankDomain = (bank: string) =>
    Object.entries(KNOWN_DOMAINS).find(([, name]) => name === bank)?.[0] ?? null;

export const senderNames = (domains: readonly string[]) => [
    ...new Set(domains.map((domain) => bankOfDomain(domain) ?? domain)),
];

/** Gmail reads braces as "any of these". */
export const gmailFilter = (domains: readonly string[]) =>
    domains.length === 1 ? (domains[0] ?? "") : `{${domains.join(" ")}}`;

interface RecentEmail {
    entryId: string | null;
    receivedAt: number;
    sender: string | null;
    status: string;
}

const NEVER_READ: ReadonlySet<string> = new Set(["unverified", "blocked", "dropped", "overLimit", "expired"]);

/** An email this guide's rule sent, newest first. Another rule's alert proves nothing, nor does one sent by hand. */
export function ruleEmail<Email extends RecentEmail>(
    recent: readonly Email[],
    domains: readonly string[],
    since: number
): Email | null {
    const listed = (sender: string) => {
        const from = domainOf(sender);
        return domains.some((domain) => from === domain || from.endsWith(`.${domain}`));
    };
    const sent = recent.filter(
        ({ receivedAt, sender, status }) =>
            receivedAt >= since && sender !== null && !NEVER_READ.has(status) && listed(sender)
    );
    return sent.find(({ status }) => HAS_ENTRY.has(status)) ?? sent[0] ?? null;
}

export const wasRead = (status: string) => !NEVER_READ.has(status);

const HAS_ENTRY: ReadonlySet<string> = new Set(["filed", "matched", "held"]);

export const hasEntry = (email: { status: string }) => HAS_ENTRY.has(email.status);

/** What to call a sender on screen, and whose logo to show. */
export const senderOf = (address: string) => ({
    domain: domainOf(address),
    name: knownBank(address) ?? address,
});

export type SetupStage = "first" | "landed" | "manage" | "resume" | "watching";

/** What the page opens on once there is an address. An empty guide is one the user finished or turned down. */
export function setupStage(firstEmailAt: number | null, savedGuide: string | null): SetupStage {
    const guide = readGuide(savedGuide);
    if (guide !== null) {
        return isWatching(guide) ? "watching" : "resume";
    }
    if (firstEmailAt === null) {
        return "first";
    }
    return savedGuide === null ? "landed" : "manage";
}

const GOOGLE_HOSTS = /(?:^|\.)google\.com$/u;

/** The link comes out of an email, so it opens only when it is Google's own. */
export const googleLink = (link: string | null) => {
    const url = link === null ? null : URL.parse(link);
    return url?.protocol === "https:" && GOOGLE_HOSTS.test(url.hostname) ? url.href : null;
};
