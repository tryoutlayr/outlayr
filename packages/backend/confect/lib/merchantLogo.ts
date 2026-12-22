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

export const logoExists = Effect.fn("MerchantLogo.exists")(
    function* logoExists(domain: string) {
        const url = merchantLogoUrl(`merchants/${domain}`);
        if (url === null || !isMerchantDomain(domain)) {
            return false;
        }
        const response = yield* HttpClient.execute(HttpClientRequest.get(url));
        if (response.status !== 200) {
            return false;
        }
        const bytes = new Uint8Array(yield* response.arrayBuffer);
        return isRealLogo(response.status, response.headers["content-type"] ?? null, bytes).ok;
    },
    Effect.timeout(LOGO_CHECK_TIMEOUT_MS),
    Effect.orElseSucceed(() => false),
    Effect.provide(outboundHttp)
);
