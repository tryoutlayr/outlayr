import type { WebhookStatus } from "@outlayr/backend/confect/webhooks.spec";
import { INBOUND_PATH, INBOUND_TOKEN_PREFIX, SIGNING_SECRET_PREFIX } from "@outlayr/shared/webhooks";

export type WebhookStatusView = typeof WebhookStatus.Type;
export type WebhookEndpoint = WebhookStatusView["endpoints"][number];

const BASE64_PADDING = /[=]+$/;
const SECRET_BYTES = 32;

function encodeBase64Url(bytes: Uint8Array): string {
    return btoa(String.fromCodePoint(...bytes))
        .replaceAll("+", "-")
        .replaceAll("/", "_")
        .replace(BASE64_PADDING, "");
}

const mint = (prefix: string) => `${prefix}${encodeBase64Url(crypto.getRandomValues(new Uint8Array(SECRET_BYTES)))}`;

export const newInboundToken = () => mint(INBOUND_TOKEN_PREFIX);

export const newSigningSecret = () => mint(SIGNING_SECRET_PREFIX);

export function inboundEndpoint(siteUrl: string | undefined): { display: string; full: string } | null {
    if (!siteUrl) {
        return null;
    }
    let url: URL;
    try {
        url = new URL(siteUrl);
    } catch {
        return null;
    }
    const base = url.pathname.replace(/\/+$/, "");
    return {
        display: `${url.host}${base}${INBOUND_PATH}`,
        full: `${url.origin}${base}${INBOUND_PATH}`,
    };
}

export function endpointAddress(url: string): string {
    try {
        const parsed = new URL(url);
        const path = parsed.pathname === "/" ? "" : parsed.pathname;
        return `${parsed.host}${path}`;
    } catch {
        return url;
    }
}
