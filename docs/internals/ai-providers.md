# AI providers

Every model call goes through `@outlayr/ai` (`packages/ai`), which wraps TanStack AI. The harness (prompts, schemas, routing, consent, quotas, tracing) is ours and stays the same whatever model answers. A deployment picks providers with env vars; the code never names one outside `packages/ai/src/providers/`.

## Capture and import

`generateObject` and `generateGrounded` prepend the same Outlayr rules to each task's system instructions. Keep names, transcripts, notifications and document contents in user messages. Select the fields the task needs before serializing them. A caller can pass a wider record than its TypeScript type shows.

A schema checks the shape of an answer. The feature still checks its evidence. CSV and PDF classification can only return labels from the current batch. A grounded logo needs a matching source host, so providers that omit sources can still identify a merchant but lose the grounded logo.

Merchant suggestions use the same catalog as the app and logo seed. Only an exact alias match on the normalized name or cleaned statement descriptor supplies a candidate name and usual category. The fast suggestion prompt omits the catalog domain. It can fill a missing logo domain only when the returned brand matches that entry too. The fallback uses a local site when the charge currency identifies one. A high-confidence model domain takes precedence. Grounded lookups still require a source.

Grounded lookup verifies the brand in its market. An exact catalog match or an alias before a branch qualifier can supply a search lead. Prefixes must allow partial matches. A single-word prefix also needs a local site for the charge currency. Currency selects the local address when available. A catalog lead is never a source. A branch name in a descriptor is a clue to the country, not a requirement to prove the store exists.

For Venezuelan merchants without a catalog lead, broad searches often find directories first. Start with likely storefronts using the full trading name, shorter brand and local domain endings. If those miss, broaden to the brand and service in the local market. Use the region when provided and fall back to VES when the region is missing. Other markets keep the broader search first because guessing a host can surface a previous owner's site. A host mentioned only in the query cannot verify a logo.

A merchant lookup is two calls. The first reads what the person wrote, names the business and picks their category, and has no search tool. The second searches and receives only that name with the currency, income flag, language, region and a catalog lead, so no other word of a note can reach a query, whatever the model does. The shared list takes only what the second call answered, keyed by the name it confirmed. A page title or the site's own address has to say that name too (`isPublicName`). A fast suggestion has no search behind it, so only a catalog brand or a name its site repeats is shared, without tags or emoji when the note said more. Picking the name out of the note is still the model's judgment: `isBusinessName` refuses the picks that kept an address, an account number or a joining word like "con".

Search can silently substitute a popular chain for a similarly spelled local seller. For single-word Latin names in the catalog and Latin descriptors, the returned name needs support in the descriptor through a name, alias or abbreviation. Both the reply and shared knowledge require a named merchant, medium or high confidence and an HTTP(S) result on the proposed host or a subdomain. A matching host alone cannot prove ownership. Shared knowledge also requires a canonical category.

Before returning or sharing a grounded domain, the backend fetches its image through the logo Worker and applies the phone's image checks. It can try one other official domain already supported by the search results. If the model supplies only one supported site, the catalog storefront can fill the second slot when the brand name matches and its own host appears in the results. An order or shop subdomain can also support its parent when the parent's first label matches the merchant name, optionally without a leading article. Neither fallback requires another search. If neither image passes, the name and category survive and the domain stays blank. The fast suggestion path does not wait for image downloads.

An account Ori opens has its company looked up the same way (`accountBrand.ts`), but only when the voice model says it is a company: a private name never leaves as a search. The answers stay under `ac` plus the region, in the place of a currency, because a name heard wrong for a bank ("Taquenos" for Takenos) would put its logo on a shop.

The routing benchmark measures suggestions without search. Evaluate grounded lookups separately with a ledger tree for queued jobs and without one for scheduled lookups. Count missing domains separately from mismatches, and check that personal transfers trigger no searches.

## Speech to text

Voice entry transcribes through the same package, with its own registry (`speechProviders` in `speech-registry.ts`) so the Convex bundle does not pull every text SDK in.

- Groq, Grok and OpenAI-compatible servers have no stream, so the phone records an M4A and sends it to `speak`, which transcribes and parses in one action. A `clip` session counts no capture and grants no stream credit; `speak` counts it.
- `token` is still filled for ElevenLabs so builds older than `session` keep streaming.

**Why OpenAI skips the relay.** `apps/voice-relay` exists so ElevenLabs never sees the phone, which is what the privacy policy promises for the hosted app. Hosted Outlayr stays on ElevenLabs. A deployment that picks OpenAI is self-hosted and chose that provider, so the phone opens `wss://api.openai.com/v1/realtime` itself with the ephemeral secret, sent as the `openai-insecure-api-key.` subprotocol. The secret expires in two minutes and is scoped to one transcription session, so the API key never leaves Convex.

## Voice threads

A mid-sentence pause can score 0.88 on Scribe’s turn probability. That signal can start a preview, but only the committed transcript or fallback clip ends the take. One paid capture can produce many changing transcripts, so its credit bounds the number of speculative parses even if a client ignores the phone’s limit.

We dropped `@convex-dev/agent` so voice runs on every text provider; it only takes an AI SDK model.

The model sees at most one prior exchange, the most recent valid draft and its transcript within the last 12 turns. We replay the normalized draft the user saw. A correction names the fields to replace, so an incidental change in the model's answer cannot overwrite an unrelated field. A new transaction starts empty.

## Adding a provider

Run the receipt and grounded live tests against it before claiming support.

## Testing

Offline tests exercise the checks around the model. The opt-in `*.live.test.ts` suites exercise interpretation by the configured provider and spend tokens. Compare the same fixtures on the same model before attributing an accuracy change to a prompt.

A test that mocks `@outlayr/ai/model` must not import `@outlayr/ai/testing` inside the mock factory: it imports the module being mocked and the import never settles.

## Traps

- **An aborted `chat()` resolves.** It returns an empty answer instead of rejecting, so `generate.ts` checks the signal after every call and fails with `providerError`.
- **Model ids are closed unions.** Each adapter types its model list, but ours come from env, so every provider casts once, at `connect`. An id outside TanStack's list still works; for Anthropic it loses native structured output and falls back to a forced tool call.
- **No portable token cap.** TanStack AI has no `maxTokens`; each provider puts it in a different `modelOptions` key, which `outputLimit` owns.
- **OpenAI keeps requests unless told not to.** The Responses API stores each one by default, so the OpenAI provider sends `store: false` through `requestOptions`, which every request carries. Grok's adapter already defaults to it.
- **No typed errors.** Failures are plain `Error`s; only structured-output failures carry a `code`. `errors.ts` maps those to `invalidResponse` and everything else to `providerError`.
- **Every call needs a `threadId`.** One-shot calls get a fresh UUID.
- **Effect leaves objects open.** Its JSON Schema allows extra keys unless asked otherwise, and Anthropic's native structured output rejects that with a 400 (Grok accepts it). `closedJsonSchema` builds the schema with `onExcessProperty: "error"`.
- **A failed call throws before `onError`.** `chat({ stream: false })` throws on the `RUN_ERROR` chunk, and an abort runs `onAbort`, so `tracing.ts` records from `onChunk` and `onAbort` too, once per call.
- **Provider SDKs retry on their own.** Every provider turns retries off (`maxRetries: 0`, OpenRouter's `retryConfig`): the backend's timeouts and its Sonnet retry assume one attempt.
- **Hosted search caps differ.** Only Anthropic honors `maxSearches`; the others search as often as the model likes within one turn (Grok ran 5 searches for one lookup). Spend records the measured count: from usage where the provider reports it (Anthropic, OpenRouter), else from the provider-executed search calls. The default prices are Claude's; set `GROUNDED_SEARCH_PRICE_MICROS` and the `GROUNDED_*_PRICE_MICROS_PER_TOKEN` overrides for another provider.
- **Not every provider grounds.** OpenRouter's adapter drops url citations, so its answers carry no sources and never publish to shared merchant knowledge. Gemini cites through Google redirect URLs, which the harness drops, so its answers carry no sources and never publish either. `openai-compatible` has no hosted search, so lookups are skipped and the expense keeps its ordinary ungrounded enrichment. With `FIRECRAWL_API_KEY` set, every provider searches through Firecrawl instead and its result URLs are the sources, so these gaps close.
- **An aborted transcription resolves too.** `transcribe` in `speech.ts` checks the signal the same way, and maps an empty transcript to `noTranscript`.
- **Realtime sample rates differ.** Scribe takes PCM16 at 16 kHz, OpenAI at 24 kHz; the phone resamples to the rate each protocol declares.
- **Keyless servers still need a key.** The OpenAI client refuses an empty one, so `openai-compatible` sends `unused` when `OPENAI_COMPATIBLE_API_KEY` is unset; Ollama and LM Studio ignore it.
