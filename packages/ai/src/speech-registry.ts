import { elevenlabsSpeech } from "./providers/elevenlabs";
import { grokSpeech } from "./providers/grok";
import { groqSpeech } from "./providers/groq";
import { openaiSpeech } from "./providers/openai";
import { openaiCompatibleSpeech } from "./providers/openai-compatible";

export const speechProviders = {
    elevenlabs: elevenlabsSpeech,
    grok: grokSpeech,
    groq: groqSpeech,
    openai: openaiSpeech,
    "openai-compatible": openaiCompatibleSpeech,
} satisfies (typeof import("#speech-registry"))["speechProviders"];
