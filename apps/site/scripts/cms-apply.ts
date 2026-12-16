import { readFileSync } from "node:fs";

import type { D1Database } from "@cloudflare/workers-types";
import type { Database } from "emdash";
import { applySeed, validateSeed } from "emdash/seed";
import type { SeedFile } from "emdash/seed";
import { Kysely } from "kysely";
import { D1Dialect } from "kysely-d1";
import { getPlatformProxy } from "wrangler";

const remote = process.argv.includes("--remote");
const seed: SeedFile = JSON.parse(readFileSync("seed/.content.json", "utf-8"));
const validation = validateSeed(seed, { validateContent: true });
if (!validation.valid) {
    throw new Error(validation.errors.join("\n"));
}

const proxy = await getPlatformProxy<{ DB: D1Database }>({
    configPath: "scripts/cms-d1.json",
    remoteBindings: remote,
    persist: remote ? false : { path: ".cloudflare/state/v3" },
});
const db = new Kysely<Database>({ dialect: new D1Dialect({ database: proxy.env.DB }) });
try {
    const result = await applySeed(db, seed, { onConflict: "update", includeContent: true });
    process.stdout.write(`${JSON.stringify(result.content)}\n`);
} finally {
    await db.destroy();
    await proxy.dispose();
}
