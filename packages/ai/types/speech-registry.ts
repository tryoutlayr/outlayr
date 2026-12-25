import type { SpeechProvider, SpeechProviderName } from "../src/speech-provider";

// What `#speech-registry` resolves to for types, for the reason in ./registry.ts.
export declare const speechProviders: Readonly<Record<SpeechProviderName, SpeechProvider>>;
