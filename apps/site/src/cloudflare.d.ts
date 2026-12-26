// Loading the entire Workers runtime globally replaces the browser DOM types used by the client.
type ExecutionContext = import("@cloudflare/workers-types").ExecutionContext;
type Env = import("@cloudflare/config/public").InferEnv<
    ReturnType<typeof import("../cloudflare.config").default>["worker"]
>;
interface Fetcher {
    fetch: typeof fetch;
}
interface Request {
    readonly cf?: Pick<import("@cloudflare/workers-types").IncomingRequestCfProperties, "country">;
}
interface RequestInit {
    cf?: { cacheEverything?: boolean; cacheTtlByStatus?: Record<string, number> };
}
interface D1PreparedStatement {
    all: <Row>() => Promise<{ results: Row[] }>;
}
interface D1Database {
    batch: <Row>(statements: D1PreparedStatement[]) => Promise<{ results: Row[] }[]>;
    prepare: (query: string) => D1PreparedStatement;
}
interface HTMLRewriterElement {
    getAttribute: (name: string) => string | null;
    setAttribute: (name: string, value: string) => HTMLRewriterElement;
}
declare class HTMLRewriter {
    on(selector: string, handlers: { element?: (element: HTMLRewriterElement) => void }): HTMLRewriter;
    transform(response: Response): Response;
}
interface CacheStorage {
    readonly default: Cache;
}
declare module "cloudflare:workers" {
    export const env: Env;
    export function waitUntil(promise: Promise<unknown>): void;
}
declare module "*.wasm" {
    const module: WebAssembly.Module;
    export default module;
}
