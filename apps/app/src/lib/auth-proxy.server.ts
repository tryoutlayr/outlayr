// Cloudflare names this server in `cf-connecting-ip` on the hop to Convex, so the visitor rides in a header
// the shared secret vouches for.
export async function forAuthProxy(request: Request, secret: string | undefined): Promise<Request> {
    const headers = new Headers(request.headers);
    for (const name of request.headers.keys()) {
        if (name.startsWith("x-outlayr-")) {
            headers.delete(name);
        }
    }

    if (secret) {
        const clientIp = headers.get("cf-connecting-ip")?.trim();
        headers.delete("cf-connecting-ip");
        headers.set("x-outlayr-proxy-secret", secret);
        if (clientIp) {
            headers.set("x-outlayr-client-ip", clientIp);
        }
    }

    const body = request.body === null ? undefined : await request.arrayBuffer();
    return new Request(request.url, { body, headers, method: request.method });
}
