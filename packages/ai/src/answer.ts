import type { AdapterYieldChunk, TextOptions } from "@tanstack/ai";
import { EventType } from "@tanstack/ai";
import { BaseTextAdapter } from "@tanstack/ai/adapters";

/** What a source tells the chat while it works. `text` is JSON to append to the answer so far. */
export type AnswerEvent<Answer = unknown> =
    | { readonly type: "answer"; readonly answer: Answer }
    | { readonly type: "text"; readonly delta: string }
    | { readonly type: "thinking"; readonly delta: string };

export type AnswerSource = (options: TextOptions) => AsyncIterable<AnswerEvent>;

const streamsAnswer = () => true;
// The answer arrives as an event, so the text before it may differ from it.
const answerSource = () => "event" as const;

/**
 * A chat adapter over an answer we have already checked. `chat()` streams, stores and replays whatever its adapter
 * writes, so the model is called inside the source and its raw output never becomes part of the conversation.
 */
export class AnswerAdapter extends BaseTextAdapter<"answer", Record<string, never>, readonly ["text"], never> {
    override readonly name = "answer";
    readonly supportsCombinedToolsAndSchema = streamsAnswer;
    readonly combinedStructuredOutputSource = answerSource;
    override readonly structuredOutput = () => Promise.reject(new Error("An answer is only streamed"));
    private readonly source: AnswerSource;

    constructor(source: AnswerSource) {
        super({}, "answer");
        this.source = source;
    }

    override async *chatStream(options: TextOptions): AsyncGenerator<AdapterYieldChunk> {
        const { model } = this;
        const messageId = this.generateId();
        const thoughtId = `${messageId}-thinking`;
        const at = () => ({ model, timestamp: Date.now() });
        let thinking = false;
        let writing = false;
        const endThinking = function* endThinking(): Generator<AdapterYieldChunk> {
            if (thinking) {
                thinking = false;
                yield { ...at(), messageId: thoughtId, type: EventType.REASONING_MESSAGE_END };
                yield { ...at(), messageId: thoughtId, type: EventType.REASONING_END };
            }
        };
        const startWriting = function* startWriting(): Generator<AdapterYieldChunk> {
            yield* endThinking();
            if (!writing) {
                writing = true;
                yield { ...at(), name: "structured-output.start", type: EventType.CUSTOM, value: { messageId } };
                yield { ...at(), messageId, role: "assistant", type: EventType.TEXT_MESSAGE_START };
            }
        };
        for await (const event of this.source(options)) {
            if (event.type === "thinking") {
                if (!thinking) {
                    thinking = true;
                    yield { ...at(), messageId: thoughtId, type: EventType.REASONING_START };
                    yield {
                        ...at(),
                        messageId: thoughtId,
                        role: "reasoning",
                        type: EventType.REASONING_MESSAGE_START,
                    };
                }
                yield { ...at(), delta: event.delta, messageId: thoughtId, type: EventType.REASONING_MESSAGE_CONTENT };
                continue;
            }
            yield* startWriting();
            if (event.type === "text") {
                yield { ...at(), delta: event.delta, messageId, type: EventType.TEXT_MESSAGE_CONTENT };
                continue;
            }
            yield { ...at(), messageId, type: EventType.TEXT_MESSAGE_END };
            yield {
                ...at(),
                name: "structured-output.complete",
                type: EventType.CUSTOM,
                value: { messageId, object: event.answer, raw: JSON.stringify(event.answer) },
            };
            yield {
                ...at(),
                finishReason: "stop",
                runId: options.runId ?? messageId,
                threadId: options.threadId ?? messageId,
                type: EventType.RUN_FINISHED,
            };
        }
    }
}
