import type { TextProvider, TextProviderName } from "../src/provider";

// What `#registry` resolves to for types. The apps type-check the backend, and following the real registry would load
// every AI vendor's SDK, thousands of declaration files, into each of their programs.
export declare const textProviders: Readonly<Record<TextProviderName, TextProvider>>;
