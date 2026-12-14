// The ledger's 13-digit ceiling (apps/native/src/domain/numpad.ts) keeps cent arithmetic inside float64's safe range.
export const MAX_AMOUNT = 9_999_999_999_999;

export const MAX_DOMAIN_LENGTH = 253;

export const DOMAIN_PATTERN = /^[a-z0-9-]+(\.[a-z0-9-]+)+$/;

const MERCHANT_HOST = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;
const FORBIDDEN_LOGO_ORIGINS = [/(^|\.)logo\.dev$/i, /(^|\.)itunes\.apple\.com$/i, /(^|\.)mzstatic\.com$/i];
// A shop's page on a site builder serves the builder's favicon, so its logo would be the builder's. The builder's own
// apex (canva.com, wix.com) stays allowed: paying for the builder itself is a real merchant.
const SITE_BUILDER_TENANT =
    /\.(?:canva\.site|wixsite\.com|square\.site|squarespace\.com|godaddysites\.com|weebly\.com|wordpress\.com|blogspot\.com|business\.site|carrd\.co|mystrikingly\.com|strikingly\.com|webflow\.io|webnode\.[a-z.]+|jimdosite\.com|site123\.me|myshopify\.com|ueniweb\.com|framer\.website|notion\.site|github\.io|netlify\.app|vercel\.app|pages\.dev)$/i;

export function isMerchantDomain(host: string): boolean {
    return (
        host.length <= MAX_DOMAIN_LENGTH &&
        MERCHANT_HOST.test(host) &&
        !FORBIDDEN_LOGO_ORIGINS.some((pattern) => pattern.test(host)) &&
        !SITE_BUILDER_TENANT.test(host)
    );
}

export const MAX_TAGS = 3;
export const MAX_TAG_LENGTH = 24;

export const PICTOGRAPHIC = /\p{Extended_Pictographic}/u;
