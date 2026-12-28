import * as Effect from "effect/Effect";
import { Parser } from "htmlparser2";
import PostalMime from "postal-mime";
import type { Address } from "postal-mime";

export const MAX_EMAIL_TEXT = 4000;
const MAX_HEADER = 300;

export interface EmailText {
    /** Epoch milliseconds. A hand-forwarded date has no zone and is read as UTC, so it can be hours off. */
    readonly date: number | null;
    /**
     * Null when the message arrived as the bank sent it. Otherwise a person forwarded it by hand: this is that
     * person's address, and `from`, `date` and `subject` are lines in the body that anyone could have typed.
     */
    readonly forwardedBy: string | null;
    readonly from: string;
    readonly subject: string;
    readonly text: string;
}

const DROPPED = new Set(["noscript", "script", "style", "template", "title"]);
const HIDDEN = /display\s*:\s*none|visibility\s*:\s*hidden|(?:max-height|opacity)\s*:\s*0(?:px)?\s*(?:[;!]|$)/iu;
const LINES = new Set(
    "address article blockquote br center div footer h1 h2 h3 h4 h5 h6 header hr li ol p pre section table tr ul".split(
        " "
    )
);

function htmlText(html: string): string {
    let text = "";
    let hiddenDepth = 0;
    const breakAt = (tag: string) => {
        if (LINES.has(tag)) {
            text += "\n";
        } else if (tag === "td" || tag === "th") {
            // A tab, because a space between two figures would read as a thousands mark.
            text += "\t";
        }
    };
    const parser = new Parser({
        onclosetag(tag) {
            if (hiddenDepth > 0) {
                hiddenDepth -= 1;
            } else {
                breakAt(tag);
            }
        },
        onopentag(tag, attributes) {
            const { hidden, style = "" } = attributes;
            if (hiddenDepth > 0 || DROPPED.has(tag) || hidden !== undefined || HIDDEN.test(style)) {
                hiddenDepth += 1;
            } else {
                breakAt(tag);
            }
        },
        ontext(data) {
            if (hiddenDepth === 0) {
                // Non-breaking spaces stay: a run of them is padding, which `tidy` turns into a tab.
                text += data.replaceAll(/[\t\n\f\r ]+/gu, " ");
            }
        },
    });
    parser.end(html);
    return text;
}

const tidy = (text: string) =>
    text
        // Invisible characters pad previews and can split a word or a number in two.
        .replaceAll(/[\p{Cf}\u034F]/gu, "")
        .replaceAll(/<?https?:\/\/[^\s>]+>?/giu, "")
        // Gmail writes bold as *bold* in the plain part of a forward.
        .replaceAll(/(?<![*\S])\*(?=[^\s*])([^*\n]+)\*(?!\*)/gu, "$1")
        // Card networks pad the shop's name to a fixed width before its city; the gap is all that tells them apart.
        .replaceAll(/[^\S\n\t]{4,}/gu, "\t")
        .replaceAll(/[^\S\n\t]+/gu, " ")
        .replaceAll(/ ?\t[ \t]*/gu, "\t")
        .replaceAll(/\s*\n\s*/gu, "\n")
        .trim();

// The last replacement drops half of an emoji cut in two, which JSON cannot carry to the provider.
const cut = (text: string, length: number) => text.slice(0, length).replace(/[\uD800-\uDBFF]$/, "");
const header = (text: string) => cut(tidy(text).replaceAll(/\s+/gu, " "), MAX_HEADER);

const FORWARD_MARK = /^-{2,} ?(?:forwarded message|mensaje reenviado|mensagem (?:re)?encaminhada) ?-{2,}$/iu;
const FORWARD_SUBJECT = /^(?:fwd?|rv|reenv|enc)\s*:/iu;
const INNER_HEADERS = {
    date: /^(?:date|sent|fecha|data|enviad[oa](?: el| em)?)\s*:\s*(.*)$/iu,
    from: /^(?:from|de)\s*:\s*(.*)$/iu,
    subject: /^(?:subject|asunto|assunto)\s*:\s*(.*)$/iu,
    to: /^(?:to|para|cc)\s*:\s*(.*)$/iu,
};
type InnerHeader = keyof typeof INNER_HEADERS;

function innerHeader(line: string | undefined) {
    for (const name of ["from", "date", "subject", "to"] satisfies InnerHeader[]) {
        const value = INNER_HEADERS[name].exec(line ?? "")?.[1];
        if (value !== undefined) {
            return { name, value };
        }
    }
    return null;
}

const MONTHS = [
    ["jan", "ene"],
    ["feb", "fev"],
    ["mar"],
    ["apr", "abr"],
    ["may", "mai"],
    ["jun"],
    ["jul"],
    ["aug", "ago"],
    ["sep", "set"],
    ["oct", "out"],
    ["nov"],
    ["dec", "dic", "dez"],
];

function innerDate(value: string): number | null {
    const year = /(?<!\d)20\d{2}(?!\d)/u.exec(value)?.[0];
    // The day comes first here so that the weekday in "mar, 8 dic" is not taken for March.
    const dayFirst = /(?<!\d)(\d{1,2})\.? (?:de )?(\p{L}{3})/u.exec(value);
    const monthFirst = /(\p{L}{3})\p{L}*\.? (\d{1,2})(?![\d:])/u.exec(value);
    for (const [day, name] of [
        [dayFirst?.[1], dayFirst?.[2]],
        [monthFirst?.[2], monthFirst?.[1]],
    ]) {
        const month = MONTHS.findIndex((names) => names.includes(name?.toLowerCase() ?? ""));
        if (year !== undefined && day !== undefined && month !== -1) {
            const [, hour = "12", minute = "0", half] =
                /(\d{1,2}):(\d{2})(?::\d{2})?(?:\s*([ap])\.?\s?m)?/iu.exec(value) ?? [];
            const hours =
                half === undefined ? Number(hour) : (Number(hour) % 12) + (half.toLowerCase() === "p" ? 12 : 0);
            return Date.UTC(Number(year), month, Number(day), hours, Number(minute));
        }
    }
    return null;
}

/** The message inside a hand-forwarded one, or null when there is none. */
function innerEmail(text: string, outerSubject: string): Omit<EmailText, "forwardedBy"> | null {
    const lines = text.split("\n");
    const start = lines.findIndex(
        (line, index) =>
            INNER_HEADERS.from.test(line) &&
            (FORWARD_MARK.test(lines[index - 1] ?? "") || FORWARD_SUBJECT.test(outerSubject))
    );
    if (start === -1) {
        return null;
    }
    const found = new Map<InnerHeader, string>();
    let last: InnerHeader = "from";
    let index = start;
    for (; index < lines.length; index += 1) {
        const line = innerHeader(lines[index]);
        const next = innerHeader(lines[index + 1]);
        if (line !== null && (line.name === "to" || !found.has(line.name))) {
            found.set(line.name, line.value);
            last = line.name;
        } else if (line === null && next !== null && !found.has(next.name)) {
            // A long header wraps onto its own line in a plain text part.
            found.set(last, `${found.get(last) ?? ""} ${lines[index]}`);
        } else {
            break;
        }
    }
    const from = found.get("from");
    const subject = found.get("subject");
    const date = found.get("date");
    if (from === undefined || subject === undefined || date === undefined) {
        return null;
    }
    return {
        date: innerDate(date),
        from: header(from),
        subject: header(subject),
        text: lines.slice(index).join("\n"),
    };
}

const senderText = (from: Address | undefined) => header([from?.name, from?.address && `<${from.address}>`].join(" "));

/** Null when the bytes are not a message the parser accepts. */
export const parseEmail = Effect.fn("EmailText.parseEmail")(function* parseEmail(raw: Uint8Array) {
    // The parser's error is dropped here: its message can quote the email.
    const message = yield* Effect.promise(() => PostalMime.parse(raw).catch(() => null));
    if (message === null) {
        return null;
    }
    const plain = tidy(message.text ?? "");
    // A plain part without a single digit is a "view this in a browser" stub: every bank fact has a figure in it.
    const text = /\d/u.test(plain) ? plain : tidy(htmlText(message.html ?? "")) || plain;
    const from = senderText(message.from);
    const subject = header(message.subject ?? "");
    const inner = innerEmail(text, subject);
    const sentAt = Date.parse(message.date ?? "");
    const email: EmailText =
        inner === null
            ? { date: Number.isNaN(sentAt) ? null : sentAt, forwardedBy: null, from, subject, text }
            : { ...inner, forwardedBy: message.from?.address ?? "" };
    return { ...email, text: cut(email.text, MAX_EMAIL_TEXT) };
});
