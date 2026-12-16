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
interface CacheStorage {
    readonly default: Cache;
}
declare module "cloudflare:workers" {
    export const env: Env;
}
declare module "*.wasm" {
    const module: WebAssembly.Module;
    export default module;
}
