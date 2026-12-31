const SCHEME_PREFIX = /^[a-zA-Z][\w+.-]*:\/\//;
const RETURN_HOST = "mercadopago";
const FALLBACK_SCHEME = "outlayr";

export interface MercadoPagoCode {
    readonly code: string;
    readonly state: string;
}

export type MercadoPagoReturn = (MercadoPagoCode & { readonly kind: "code" }) | { readonly kind: "canceled" };

export function mercadoPagoReturnUrl(scheme: string | null | undefined): string {
    const configured = scheme?.trim();
    return `${configured || FALLBACK_SCHEME}://${RETURN_HOST}`;
}

/** Null when the link is not the Mercado Pago return, so the router can handle it normally. */
export function parseMercadoPagoReturn(raw: string): MercadoPagoReturn | null {
    const bare = raw.replace(SCHEME_PREFIX, "").replace(/^\/+/, "");
    const queryStart = bare.indexOf("?");
    const pathname = queryStart === -1 ? bare : bare.slice(0, queryStart);
    const query = queryStart === -1 ? "" : (bare.slice(queryStart + 1).split("#")[0] ?? "");
    const [host, ...rest] = pathname.split("/").filter(Boolean);
    if (host?.toLowerCase() !== RETURN_HOST || rest.length > 0) {
        return null;
    }
    const params = new URLSearchParams(query);
    const code = params.get("code");
    const state = params.get("state");
    if (params.get("error") !== null || !code || !state) {
        return { kind: "canceled" };
    }
    return { code, kind: "code", state };
}

/** One state works once on the server, and the browser result and the deep link can report the same return. */
export function createMercadoPagoFinisher(finish: (input: MercadoPagoCode) => Promise<void>) {
    const started = new Map<string, Promise<void>>();
    return (input: MercadoPagoCode): Promise<void> => {
        const existing = started.get(input.state);
        if (existing !== undefined) {
            return existing;
        }
        let attempt: Promise<void>;
        try {
            attempt = finish(input);
        } catch (error) {
            attempt = Promise.reject(error);
        }
        started.set(input.state, attempt);
        return attempt;
    };
}
