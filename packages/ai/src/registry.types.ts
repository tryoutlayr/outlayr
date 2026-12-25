import type { TextProvider, TextProviderName } from "./provider";
import type { SpeechProvider, SpeechProviderName } from "./speech-provider";

// What `#registry` and `#speech-registry` resolve to for types. The apps type-check the backend, and following the
// real registries would load every AI vendor's SDK, about 5,000 declaration files, into each of their programs.
export declare const textProviders: Readonly<Record<TextProviderName, TextProvider>>;
export declare const speechProviders: Readonly<Record<SpeechProviderName, SpeechProvider>>;
