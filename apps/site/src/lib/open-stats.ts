import { ConvexHttpClient } from "convex/browser";
import { makeFunctionReference } from "convex/server";

import { ENV } from "@/env";
import { edgeCached } from "@/lib/edge-cache";

type Monthly<K extends string> = readonly ({ readonly month: string } & Readonly<Record<K, number>>)[];

export interface OpenStats {
    readonly accounts: { readonly months: Monthly<"added">; readonly weeks: readonly number[] };
    readonly computedAt: number;
    readonly github: {
        readonly contributors: number;
        readonly months: Monthly<"mergedPrs">;
        readonly stars: number;
    } | null;
    readonly posthog: {
        readonly months: Monthly<"entries" | "people">;
        readonly weeks: readonly { readonly countries: number; readonly entries: number; readonly people: number }[];
    } | null;
    readonly revenue: { readonly activeSubscriptions: number; readonly months: Monthly<"proceeds"> } | null;
}

const latest = makeFunctionReference<"query", Record<string, never>, OpenStats | null>("openStats:latest");

// The stats are recomputed on a schedule, so a few minutes of staleness costs nothing.
const STATS_TTL_SECONDS = 600;

const queryLatest = (url: string) =>
    edgeCached("open-stats", STATS_TTL_SECONDS, () => new ConvexHttpClient(url).query(latest, {}));

export async function getOpenStats() {
    const url = ENV.VITE_CONVEX_URL;
    if (!url) {
        return null;
    }
    try {
        return await queryLatest(url);
    } catch (error) {
        if (error instanceof Error && error.message.includes("Could not find public function")) {
            return null;
        }
        throw error;
    }
}

const PROOF_TIMEOUT_MS = 1500;

const MONTH_LENGTH = "yyyy-mm".length;

export async function getHomeStats() {
    const url = ENV.VITE_CONVEX_URL;
    if (!url) {
        return null;
    }
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<null>((resolve) => {
        timer = setTimeout(resolve, PROOF_TIMEOUT_MS, null);
    });
    try {
        const stats = await Promise.race([queryLatest(url), timeout]);
        const week = stats?.posthog?.weeks.at(-1);
        const thisMonth = new Date().toISOString().slice(0, MONTH_LENGTH);
        return {
            mergedPrs: stats?.github?.months.find(({ month }) => month === thisMonth)?.mergedPrs ?? null,
            week: week && week.entries > 1 && week.people > 1 && week.countries > 1 ? week : null,
        };
    } catch {
        return null;
    } finally {
        clearTimeout(timer);
    }
}

export type HomeStats = Awaited<ReturnType<typeof getHomeStats>>;
