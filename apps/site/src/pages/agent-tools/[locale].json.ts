import { isSiteLocale } from "@outlayr/shared/i18n";
import type { APIRoute } from "astro";

import { agentSite } from "@/lib/agent-tools";

export const prerender = false;
export const GET: APIRoute = async ({ params }) =>
    isSiteLocale(params.locale) ? Response.json(await agentSite(params.locale)) : new Response(null, { status: 404 });
