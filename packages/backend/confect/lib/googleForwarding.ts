import * as Effect from "effect/Effect";
import PostalMime from "postal-mime";

import type { ForwardingRequest } from "../tables/bankEmailAddresses";

export const GOOGLE_FORWARDING_SENDER = "forwarding-noreply@google.com";

const CONFIRMATION_HOSTS = new Set(["mail-settings.google.com"]);
// The email also links to `/mail/uf-`, which cancels the request.
const CONFIRMATION_PATH = "/mail/vf-";
const MAX_LINK_LENGTH = 1024;

const URLS = /https?:\/\/[^\s"'<>]+/giu;
const ADDRESSES = /[\w.%+-]+@[a-z\d-]+(?:\.[a-z\d-]+)+/giu;

function isConfirmationLink(link: string) {
    if (link.length > MAX_LINK_LENGTH || !URL.canParse(link)) {
        return false;
    }
    const { host, password, pathname, protocol, username } = new URL(link);
    return (
        protocol === "https:" &&
        CONFIRMATION_HOSTS.has(host) &&
        username === "" &&
        password === "" &&
        pathname.startsWith(CONFIRMATION_PATH)
    );
}

/**
 * Reads the code, the link and the asking Gmail address from Google's email. It arrives in the user's language, so
 * nothing here matches a word. A piece it cannot find is null, and the app still learns that the email arrived.
 */
export const forwardingRequest = Effect.fn("GoogleForwarding.request")(function* forwardingRequest(raw: ArrayBuffer) {
    // The parser's error can quote the email.
    const email = yield* Effect.promise(() => PostalMime.parse(raw).catch(() => null));
    const subject = email?.subject ?? "";
    const html = email?.html?.replaceAll("&amp;", "&") ?? "";
    const text = email?.text ?? html.replaceAll(/<[^>]*>/gu, " ");
    const links = new Set([...text.matchAll(URLS), ...html.matchAll(URLS)].map(([link]) => link));
    // Links and addresses can hold digits of their own.
    const numbers = new Set(
        text
            .replaceAll(URLS, " ")
            .replaceAll(ADDRESSES, " ")
            .match(/(?<![\d-])\d{9}(?![\d-])/gu)
    );
    const [only] = numbers;
    const asking = [...`${subject}\n${text.replaceAll(URLS, " ")}`.matchAll(ADDRESSES)]
        .map(([address]) => address.toLowerCase())
        .find((address) => address !== GOOGLE_FORWARDING_SENDER);
    const request: ForwardingRequest = {
        // Google used to print the code in the subject too, as `(#123456789)`.
        code: /\(\D{0,5}(\d{6,12})\)/u.exec(subject)?.[1] ?? (numbers.size === 1 ? (only ?? null) : null),
        link: [...links].find(isConfirmationLink) ?? null,
        requestedBy: asking ?? null,
    };
    return request;
});
