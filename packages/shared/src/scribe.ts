import * as Schema from "effect/Schema";

import { pcmToBase64 } from "./pcm";

export const SCRIBE_SAMPLE_RATE = 16_000;

export const ServerErrorType = Schema.Literals([
    "error",
    "auth_error",
    "quota_exceeded",
    "commit_throttled",
    "unaccepted_terms",
    "rate_limited",
    "queue_overflow",
    "resource_exhausted",
    "session_time_limit_exceeded",
    "input_error",
    "invalid_request",
    "chunk_size_exceeded",
    "insufficient_audio_activity",
    "transcriber_error",
]);

const ServerMessage = Schema.Union([
    Schema.Struct({ message_type: Schema.Literal("session_started") }),
    Schema.Struct({
        message_type: Schema.Literal("partial_transcript"),
        text: Schema.String,
        turn_probability: Schema.optional(Schema.Number),
    }),
    Schema.Struct({ message_type: Schema.Literal("committed_transcript"), text: Schema.String }),
    Schema.Struct({ message_type: Schema.Literal("committed_transcript_with_timestamps"), text: Schema.String }),
    Schema.Struct({ error: Schema.optional(Schema.String), message_type: ServerErrorType }),
]);

export const decodeServerMessage = Schema.decodeUnknownOption(Schema.fromJsonString(ServerMessage));

export const chunkMessage = (pcm: Uint8Array, commit: boolean) =>
    JSON.stringify({
        audio_base_64: pcmToBase64(pcm),
        commit,
        message_type: "input_audio_chunk",
        sample_rate: SCRIBE_SAMPLE_RATE,
    });
