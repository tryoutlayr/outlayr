export const INBOUND_TOKEN_PREFIX = "olh_";
export const SIGNING_SECRET_PREFIX = "whsec_";
export const INBOUND_PATH = "/hooks/in";

export type EndpointState = "active" | "failing" | "off";

const isOkStatus = (status: number) => status >= 200 && status < 300;

export function endpointState(endpoint: {
    disabledAt?: number | undefined;
    failures: number;
    lastDelivery?: { status: number } | undefined;
}): EndpointState {
    if (endpoint.disabledAt !== undefined) {
        return "off";
    }
    const failed = endpoint.lastDelivery !== undefined && !isOkStatus(endpoint.lastDelivery.status);
    return failed || endpoint.failures > 0 ? "failing" : "active";
}
