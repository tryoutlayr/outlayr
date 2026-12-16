import llmsTemplate from "../agent-text/llms.txt?raw";
import { fillPrices } from "./price-text";

export const llmsTxt = fillPrices(llmsTemplate);
