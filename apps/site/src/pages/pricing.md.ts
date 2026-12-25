import type { APIRoute } from "astro";

import { markdownResponse } from "@/lib/markdown-response";
import { fillPrices } from "@/lib/price-text";

import pricingTemplate from "../agent-text/pricing.md?raw";

export const prerender = false;

const body = fillPrices(pricingTemplate);

export const GET: APIRoute = () => markdownResponse(body);
