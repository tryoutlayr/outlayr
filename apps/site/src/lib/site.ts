export type PageRef = `/${string}`;

/** The phone apps' languages; apps/native ships plain es and pt, which serve Latin America and Brazil. */
export const APP_LANGUAGES = ["en", "de", "es-419", "es-ES", "fr", "pt-BR", "pt-PT"] as const;
/** The web app adds these, per apps/app/intlayer.config.ts; this site publishes no page in them. */
export const WEB_APP_LANGUAGES = [...APP_LANGUAGES, "it", "nl", "ja", "ko"] as const;
export const COMPANY = "danestves LLC";
export const COMPANY_URL = "https://danestves.com/";
// Outlayr, Inc. outranks us on branded and price queries, so the schema says who is who.
export const BRAND_NOTE = `Outlayr is an expense tracker app made by ${COMPANY}. It is not affiliated with Outlayr, Inc., a payments company at outlayr.com.`;
export const LICENSE = "GPL-3.0";
export const SOURCE_URL = "https://github.com/tryoutlayr/outlayr";
export const WIKIDATA_URL = "https://www.wikidata.org/wiki/Q141838558";
export const X_URL = "https://x.com/tryoutlayr";
export const INSTAGRAM_URL = "https://www.instagram.com/tryoutlayr/";
export const LINKEDIN_URL = "https://www.linkedin.com/company/tryoutlayr";
export const TIKTOK_URL = "https://www.tiktok.com/@tryoutlayr";
export const FOUNDER = {
    github: "https://github.com/danestves",
    image: "/about/daniel-esteves.webp",
    website: "https://danestves.com",
    x: "https://x.com/danestves",
} as const;

// Docker builds exclude .git, so these come from each route's and dictionary's last commit and are bumped by hand.
// The deploy pings IndexNow only for pages whose date moved.
export const PAGES_UPDATED = {
    "/": new Date(Date.UTC(2026, 11, 13)),
    "/about": new Date(Date.UTC(2026, 11, 5)),
    "/brand": new Date(Date.UTC(2026, 11, 5)),
    "/faq": new Date(Date.UTC(2026, 11, 19)),
    "/open": new Date(Date.UTC(2026, 10, 19)),
    "/pricing": new Date(Date.UTC(2026, 11, 13)),
    "/support": new Date(Date.UTC(2026, 10, 21)),
    "/tools": new Date(Date.UTC(2026, 11, 5)),
} as const;

export const CALCULATORS_UPDATED = new Date(Date.UTC(2026, 11, 3));

export function longDate(day: Date, dateLocale: string): string {
    return day.toLocaleDateString(dateLocale, {
        day: "numeric",
        month: "long",
        timeZone: "UTC",
        year: "numeric",
    });
}
