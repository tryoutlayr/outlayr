import { isRealLogo } from "@outlayr/money/logo-acceptance";
import { readIdentityLink } from "@outlayr/shared/identity-link";
import { createServerFn } from "@tanstack/react-start";
import { getRequestHeaders } from "@tanstack/react-start/server";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";

import { signedOutOf } from "./token-wait";

const MERCHANT_LOGOS_ORIGIN = "https://logos.tryoutlayr.com";
const REQUEST_TIMEOUT_MS = 6000;
const IMPORT_TIMEOUT_MS = 10_000;
const OK_MIN = 200;
const OK_MAX = 299;
const MAX_LINK_LENGTH = 2048;

const merchantLogoUrl = (domain: string) => `${MERCHANT_LOGOS_ORIGIN}/merchants/${encodeURIComponent(domain)}`;

export type IdentityLogoResult =
    | { kind: "image" | "website"; domain: string; imageKey: string; preview: string }
    | { kind: "missing" };

const MISSING: IdentityLogoResult = { kind: "missing" };
const Imported = Schema.Struct({ domain: Schema.String });
const decodeImported = Schema.decodeUnknownOption(Imported);

async function hasWebsiteLogo(domain: string): Promise<boolean> {
    try {
        const response = await fetch(merchantLogoUrl(domain), {
            signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        });
        const bytes = new Uint8Array(await response.arrayBuffer());
        return isRealLogo(response.status, response.headers.get("content-type"), bytes).ok;
    } catch {
        return false;
    }
}

// The logos worker rate-limits by connecting IP, so all web users share the app server's budget (10 imports/min).
async function importImageLink(url: string): Promise<string | null> {
    try {
        const response = await fetch(`${MERCHANT_LOGOS_ORIGIN}/images`, {
            body: url,
            method: "POST",
            signal: AbortSignal.timeout(IMPORT_TIMEOUT_MS),
        });
        if (response.status < OK_MIN || response.status > OK_MAX) {
            return null;
        }
        const decoded = decodeImported(await response.json());
        return Option.isSome(decoded) ? decoded.value.domain : null;
    } catch {
        return null;
    }
}

const LinkInput = Schema.toStandardSchemaV1(Schema.Struct({ link: Schema.String }));

/** Looks a pasted logo link up the way the phone does, so the browser never reads the worker cross-origin. */
export const checkIdentityLinkLogo = createServerFn({ method: "POST" })
    .validator(LinkInput)
    .handler(async ({ data }): Promise<IdentityLogoResult> => {
        if (data.link.length > MAX_LINK_LENGTH || signedOutOf(new Headers(getRequestHeaders()))) {
            return MISSING;
        }
        const link = readIdentityLink(data.link);
        if (link.kind !== "website") {
            return MISSING;
        }
        if (link.image !== null) {
            const imported = await importImageLink(link.image);
            if (imported !== null && (await hasWebsiteLogo(imported))) {
                return {
                    domain: link.domain,
                    imageKey: `merchants/${imported}`,
                    kind: "image",
                    preview: merchantLogoUrl(imported),
                };
            }
        }
        if (await hasWebsiteLogo(link.domain)) {
            return {
                domain: link.domain,
                imageKey: `merchants/${link.domain}`,
                kind: "website",
                preview: merchantLogoUrl(link.domain),
            };
        }
        return MISSING;
    });
