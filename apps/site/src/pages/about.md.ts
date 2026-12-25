import type { APIRoute } from "astro";

import { markdownResponse } from "@/lib/markdown-response";
import { fillPrices } from "@/lib/price-text";

import aboutTemplate from "../agent-text/about.md?raw";

export const prerender = false;

const body = fillPrices(aboutTemplate);

export const GET: APIRoute = () => markdownResponse(body);
