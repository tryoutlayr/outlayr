import { LEDGER_MCP_ORIGIN } from "@outlayr/shared/urls";
import type { APIRoute } from "astro";

import { markdownResponse } from "@/lib/markdown-response";

import authMd from "../agent-text/auth.md?raw";

export const prerender = false;

const body = authMd.replaceAll("{origin}", LEDGER_MCP_ORIGIN);

export const GET: APIRoute = () => markdownResponse(body);
