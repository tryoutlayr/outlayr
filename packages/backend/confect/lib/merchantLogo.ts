import { isRealLogo } from "@outlayr/money/logo-acceptance";
import * as Effect from "effect/Effect";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientRequest from "effect/http/HttpClientRequest";

import { outboundHttp } from "./http";
import { normalizeDomain } from "./ledgerPrompt";
import { merchantLogoUrl } from "./photoKeys";
import { isMerchantDomain } from "./sanitizeLimits";

const LOGO_CHECK_TIMEOUT_MS = 6000;

export const websiteLogoKey = (website: string) => {
    const domain = normalizeDomain(website);
    return domain === null ? null : `merchants/${domain}`;
};

/** `unknown` is a check that failed or was too slow, which says nothing about the logo. */
export type LogoCheck = "found" | "none" | "unknown";

const NO_LOGO: LogoCheck = "none";
const UNCHECKED: LogoCheck = "unknown";

export const checkLogo = Effect.fn("MerchantLogo.check")(
    function* checkLogo(domain: string) {
        const url = merchantLogoUrl(`merchants/${domain}`);
        if (url === null || !isMerchantDomain(domain)) {
            return NO_LOGO;
        }
        const response = yield* HttpClient.execute(HttpClientRequest.get(url));
        if (response.status !== 200) {
            return response.status === 404 ? NO_LOGO : UNCHECKED;
        }
        const bytes = new Uint8Array(yield* response.arrayBuffer);
        const isLogo = isRealLogo(response.status, response.headers["content-type"] ?? null, bytes).ok;
        return isLogo ? ("found" satisfies LogoCheck) : NO_LOGO;
    },
    Effect.timeout(LOGO_CHECK_TIMEOUT_MS),
    Effect.orElseSucceed(() => UNCHECKED),
    Effect.provide(outboundHttp)
);

export const logoExists = (domain: string) => Effect.map(checkLogo(domain), (check) => check === "found");
